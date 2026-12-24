import {
  Avatar,
  Button,
  Divider,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Switch,
  Textarea,
  Tooltip,
  useDisclosure,
  Link,
} from '@nextui-org/react';
import { PlusIcon } from '@web/components/PlusIcon';
import { trpc } from '@web/utils/trpc';
import { useMemo, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import dayjs from 'dayjs';
import { serverOriginUrl } from '@web/utils/env';
import ArticleList from './list';

const Feeds = () => {
  const { id } = useParams();

  const { isOpen, onOpen, onOpenChange, onClose } = useDisclosure();
  const { refetch: refetchFeedList, data: feedData } = trpc.feed.list.useQuery(
    {},
    {
      refetchOnWindowFocus: true,
    },
  );

  const navigate = useNavigate();

  const queryUtils = trpc.useUtils();

  const { mutateAsync: getMpInfo, isLoading: isGetMpInfoLoading } =
    trpc.platform.getMpInfo.useMutation({});
  const { mutateAsync: updateMpInfo } = trpc.feed.edit.useMutation({});

  const { mutateAsync: addFeed, isLoading: isAddFeedLoading } =
    trpc.feed.add.useMutation({});
  const { mutateAsync: refreshMpArticles, isLoading: isGetArticlesLoading } =
    trpc.feed.refreshArticles.useMutation();
  const {
    mutateAsync: getHistoryArticles,
    isLoading: isGetHistoryArticlesLoading,
  } = trpc.feed.getHistoryArticles.useMutation();

  const { data: inProgressHistoryMp, refetch: refetchInProgressHistoryMp } =
    trpc.feed.getInProgressHistoryMp.useQuery(undefined, {
      refetchOnWindowFocus: true,
      refetchInterval: 10 * 1e3,
      refetchOnMount: true,
      refetchOnReconnect: true,
    });

  const { data: isRefreshAllMpArticlesRunning } =
    trpc.feed.isRefreshAllMpArticlesRunning.useQuery();

  const { mutateAsync: deleteFeed, isLoading: isDeleteFeedLoading } =
    trpc.feed.delete.useMutation({});

  const [wxsLink, setWxsLink] = useState('');

  const currentMpId = id || '';

  const handleConfirm = async () => {
    const wxsLinks = [...new Set(
      wxsLink.split(/\r?\n/).map((link) => link.trim()).filter(Boolean),
    )];
    let addedCount = 0;
    let failedCount = 0;

    for (const link of wxsLinks) {
      try {
        if (!/^https:\/\/mp\.weixin\.qq\.com\/s(?:\/|\?|$)/i.test(link)) {
          throw new Error('不是有效的微信公众号文章链接');
        }

        const res = await getMpInfo({ wxsLink: link });
        if (!res[0]) {
          throw new Error('未能识别公众号信息，请检查文章链接');
        }

        const item = res[0];
        await addFeed({
          id: item.id,
          mpName: item.name,
          mpCover: item.cover,
          mpIntro: item.intro,
          updateTime: item.updateTime,
          status: 1,
        });
        addedCount += 1;

        try {
          await refreshMpArticles({ mpId: item.id });
        } catch (error) {
          toast.warning(`公众号 ${item.name} 已添加，但首次同步失败`, {
            description: error instanceof Error ? error.message : '可稍后手动更新文章',
          });
        }

        // A cache refresh failure must not turn a successfully added feed into
        // a reported import failure. The feed is already persisted at this point.
        try {
          await queryUtils.article.list.reset();
        } catch (error) {
          toast.warning(`公众号 ${item.name} 已添加，但文章列表刷新失败`, {
            description: error instanceof Error ? error.message : '重新进入页面即可刷新',
          });
        }
      } catch (error) {
        failedCount += 1;
        toast.error('添加失败', {
          description: error instanceof Error ? error.message : '请检查链接后重试',
        });
      }
    }

    try {
      await refetchFeedList();
    } catch (error) {
      toast.error('订阅列表刷新失败', {
        description: error instanceof Error ? error.message : '请重新进入订阅页面查看最新结果',
      });
    }
    if (addedCount > 0) toast.success(`成功添加 ${addedCount} 个公众号`);
    if (failedCount > 0) toast.warning(`${failedCount} 个链接未能添加，其余链接已继续处理`);
    setWxsLink('');
    onClose();
  };

  const currentMpInfo = useMemo(() => {
    return feedData?.items.find((item) => item.id === currentMpId);
  }, [currentMpId, feedData?.items]);

  const handleExportOpml = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!feedData?.items?.length) {
      return;
    }

    let opmlContent = `<?xml version="1.0" encoding="UTF-8"?>
    <opml version="2.0">
      <head>
        <title>WeChat2RSS 所有订阅源</title>
      </head>
      <body>
    `;

    const escapeXml = (value: string) =>
      value.replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[char] || char);

    feedData.items.forEach((sub) => {
      const feedUrl = `${window.location.origin}/feeds/${sub.id}.atom`;
      opmlContent += `    <outline text="${escapeXml(sub.mpName)}" type="rss" xmlUrl="${escapeXml(feedUrl)}" htmlUrl="${escapeXml(feedUrl)}"/>\n`;
    });

    opmlContent += `    </body>
    </opml>`;

    const blob = new Blob([opmlContent], { type: 'text/xml;charset=utf-8;' });
    const link = document.createElement('a');
    const objectUrl = URL.createObjectURL(blob);
    link.href = objectUrl;
    link.download = 'WeChat2RSS-All.opml';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  return (
    <>
      <div className="w2r-feeds-page">
        <div className="w2r-source-sidebar">
          <div className="pb-4 flex justify-between align-middle items-center">
            <Button
              color="primary"
              size="sm"
              onPress={onOpen}
              endContent={<PlusIcon />}
            >
              添加
            </Button>
            <div className="font-normal text-sm">
              共{feedData?.items.length || 0}个订阅
            </div>
          </div>

          <nav className="w2r-feed-nav" aria-label="公众号订阅源">
            <NavLink
              to="/feeds"
              end
              className={({ isActive }) => `w2r-feed-nav-item ${isActive ? 'is-active' : ''}`}
            >
              <span className="w2r-feed-nav-avatar w2r-feed-nav-all">全</span>
              <span className="w2r-feed-nav-copy">
                <strong>全部文章</strong>
                <small>查看所有公众号内容</small>
              </span>
              <span className="w2r-feed-nav-count">{feedData?.items.length || 0}</span>
            </NavLink>
            {feedData?.items.map((item) => (
              <NavLink
                to={`/feeds/${item.id}`}
                key={item.id}
                className={({ isActive }) => `w2r-feed-nav-item ${isActive ? 'is-active' : ''}`}
              >
                <Avatar className="w2r-feed-nav-avatar" src={item.mpCover} name={item.mpName} />
                <span className="w2r-feed-nav-copy">
                  <strong>{item.mpName}</strong>
                  <small>{item.status === 1 ? '自动更新已开启' : '自动更新已暂停'}</small>
                </span>
                <span className={`w2r-feed-nav-status ${item.status === 1 ? 'is-on' : ''}`} />
              </NavLink>
            ))}
            {feedData && feedData.items.length === 0 && (
              <div className="w2r-feed-nav-empty">
                <span>＋</span>
                <strong>还没有订阅源</strong>
                <small>添加公众号文章链接即可开始</small>
              </div>
            )}
          </nav>
        </div>
        <div className="w2r-feed-main">
          <div className="p-4 pb-0 flex justify-between">
            <h3 className="text-medium font-mono flex-1 overflow-hidden text-ellipsis break-keep text-nowrap pr-1">
              {currentMpInfo?.mpName || '全部'}
            </h3>
            {currentMpInfo ? (
              <div className="flex h-5 items-center space-x-4 text-small">
                <div className="font-light">
                  最后更新时间:
                  {dayjs(currentMpInfo.syncTime * 1e3).format(
                    'YYYY-MM-DD HH:mm:ss',
                  )}
                </div>
                <Divider orientation="vertical" />
                <Tooltip
                  content="频繁调用可能会导致一段时间内不可用"
                  color="danger"
                >
                  <Link
                    size="sm"
                    href="#"
                    isDisabled={isGetArticlesLoading}
                    onClick={async (ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      try {
                        await refreshMpArticles({ mpId: currentMpInfo.id });
                        await refetchFeedList();
                        await queryUtils.article.list.reset();
                        toast.success('公众号文章更新完成');
                      } catch (error) {
                        toast.error('公众号文章更新失败', {
                          description: error instanceof Error ? error.message : '请稍后重试',
                        });
                      }
                    }}
                  >
                    {isGetArticlesLoading ? '更新中...' : '立即更新'}
                  </Link>
                </Tooltip>
                <Divider orientation="vertical" />
                {(
                  <>
                    <Tooltip
                      content={
                        inProgressHistoryMp?.id === currentMpInfo.id
                          ? `正在获取第${inProgressHistoryMp.page}页...`
                          : currentMpInfo.hasHistory === 1
                            ? `历史文章需要分批次拉取，请耐心等候，频繁调用可能会导致一段时间内不可用`
                            : `重新核对已入库文章的发布时间；每页至少间隔5分钟，可随时停止`
                      }
                      color={
                        inProgressHistoryMp?.id === currentMpInfo.id
                          ? 'primary'
                          : 'danger'
                      }
                    >
                      <Link
                        size="sm"
                        href="#"
                        isDisabled={
                          (inProgressHistoryMp?.id
                            ? inProgressHistoryMp?.id !== currentMpInfo.id
                            : false) ||
                          isGetHistoryArticlesLoading ||
                          isGetArticlesLoading
                        }
                        onClick={async (ev) => {
                          ev.preventDefault();
                          ev.stopPropagation();

                          try {
                            if (inProgressHistoryMp?.id === currentMpInfo.id) {
                              await getHistoryArticles({ mpId: '' });
                            } else {
                              await getHistoryArticles({ mpId: currentMpInfo.id });
                            }
                          } catch (error) {
                            toast.error('历史文章任务操作失败', {
                              description: error instanceof Error ? error.message : '请稍后重试',
                            });
                            return;
                          }

                          try {
                            await refetchInProgressHistoryMp();
                          } catch (error) {
                            toast.error('获取历史文章状态失败', {
                              description: error instanceof Error ? error.message : '请稍后刷新页面',
                            });
                          }
                        }}
                      >
                        {inProgressHistoryMp?.id === currentMpInfo.id
                          ? `停止获取历史文章`
                          : currentMpInfo.hasHistory === 1
                          ? `获取历史文章`
                          : `校正发布时间`}
                      </Link>
                    </Tooltip>
                    <Divider orientation="vertical" />
                  </>
                )}

                <Tooltip content="启用服务端定时更新">
                  <div>
                    <Switch
                      size="sm"
                      onValueChange={async (value) => {
                        try {
                          await updateMpInfo({
                            id: currentMpInfo.id,
                            data: {
                              status: value ? 1 : 0,
                            },
                          });
                          await refetchFeedList();
                          toast.success(value ? '已开启自动更新' : '已暂停自动更新');
                        } catch (error) {
                          toast.error('订阅状态更新失败', {
                            description: error instanceof Error ? error.message : '请稍后重试',
                          });
                          await refetchFeedList().catch(() => undefined);
                        }
                      }}
                      isSelected={currentMpInfo?.status === 1}
                    ></Switch>
                  </div>
                </Tooltip>
                <Divider orientation="vertical" />
                <Tooltip content="仅删除订阅源，已获取的文章不会被删除">
                  <Link
                    href="#"
                    color="danger"
                    size="sm"
                    isDisabled={isDeleteFeedLoading}
                    onClick={async (ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();

                      if (window.confirm('确定删除吗？')) {
                        try {
                          await deleteFeed(currentMpInfo.id);
                          navigate('/feeds');
                          await refetchFeedList();
                          toast.success('订阅源已删除，已获取的文章仍会保留');
                        } catch (error) {
                          toast.error('删除订阅源失败', {
                            description: error instanceof Error ? error.message : '请稍后重试',
                          });
                        }
                      }
                    }}
                  >
                    删除
                  </Link>
                </Tooltip>

                <Divider orientation="vertical" />
                <Tooltip
                  content={
                    <div>
                      可添加.atom/.rss/.json格式输出, limit=20&page=1控制分页
                    </div>
                  }
                >
                  <Link
                    size="sm"
                    showAnchorIcon
                    target="_blank"
                    href={`${serverOriginUrl}/feeds/${currentMpInfo.id}.atom`}
                    color="foreground"
                  >
                    RSS
                  </Link>
                </Tooltip>
              </div>
            ) : (
              <div className="flex gap-2">
                <Tooltip
                  content="频繁调用可能会导致一段时间内不可用"
                  color="danger"
                >
                  <Link
                    size="sm"
                    href="#"
                    isDisabled={
                      isRefreshAllMpArticlesRunning || isGetArticlesLoading
                    }
                    onClick={async (ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      try {
                        await refreshMpArticles({});
                        await refetchFeedList();
                        await queryUtils.article.list.reset();
                        toast.success('全部公众号文章更新完成');
                      } catch (error) {
                        toast.error('更新全部文章失败', {
                          description: error instanceof Error ? error.message : '请稍后重试',
                        });
                      }
                    }}
                  >
                    {isRefreshAllMpArticlesRunning || isGetArticlesLoading
                      ? '更新中...'
                      : '更新全部'}
                  </Link>
                </Tooltip>
                <Link
                  href="#"
                  color="foreground"
                  onClick={handleExportOpml}
                  size="sm"
                >
                  导出OPML
                </Link>
                <Divider orientation="vertical" />
                <Link
                  size="sm"
                  showAnchorIcon
                  target="_blank"
                  href={`${serverOriginUrl}/feeds/all.atom`}
                  color="foreground"
                >
                  RSS
                </Link>
              </div>
            )}
          </div>
          <div className="p-2 overflow-y-auto">
            <ArticleList></ArticleList>
          </div>
        </div>
      </div>
      <Modal isOpen={isOpen} onOpenChange={onOpenChange}>
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader className="flex flex-col gap-1">
                添加公众号源
              </ModalHeader>
              <ModalBody>
                <Textarea
                  value={wxsLink}
                  onValueChange={setWxsLink}
                  autoFocus
                  label="分享链接"
                  placeholder="输入公众号文章分享链接，一行一条，如 https://mp.weixin.qq.com/s/xxxxxx https://mp.weixin.qq.com/s/xxxxxx"
                  variant="bordered"
                />
              </ModalBody>
              <ModalFooter>
                <Button color="danger" variant="flat" onPress={onClose}>
                  取消
                </Button>
                <Button
                  color="primary"
                  isDisabled={
                    !wxsLink.split(/\r?\n/).some((link) => /^https:\/\/mp\.weixin\.qq\.com\/s(?:\/|\?|$)/i.test(link.trim()))
                  }
                  onPress={handleConfirm}
                  isLoading={
                    isAddFeedLoading ||
                    isGetMpInfoLoading ||
                    isGetArticlesLoading
                  }
                >
                  确定
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
};

export default Feeds;

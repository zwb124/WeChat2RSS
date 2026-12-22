import {
  Modal, ModalContent, ModalHeader, ModalBody, Button, useDisclosure,
  Spinner, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Chip,
} from '@nextui-org/react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { PlusIcon } from '@web/components/PlusIcon';
import dayjs from 'dayjs';
import { StatusDropdown } from '@web/components/StatusDropdown';
import { trpc } from '@web/utils/trpc';
import { statusMap } from '@web/constants';
import { useEffect, useRef, useState } from 'react';

const AccountPage = () => {
  const { isOpen, onOpen, onClose, onOpenChange } = useDisclosure();
  const [count, setCount] = useState(0);
  const loginHandled = useRef(false);
  const lastLoginMessage = useRef('');
  const lastLoginPollError = useRef('');
  const { refetch, data, isFetching } = trpc.account.list.useQuery({});
  const queryUtils = trpc.useUtils();
  const { mutateAsync: updateAccount } = trpc.account.edit.useMutation({});
  const { mutateAsync: deleteAccount } = trpc.account.delete.useMutation({});
  const { mutateAsync: addAccount } = trpc.account.add.useMutation({});
  const {
    mutateAsync: createLoginUrl,
    data: loginData,
    reset: resetLoginUrl,
    isLoading: isCreatingLoginUrl,
    error: loginUrlError,
  } = trpc.platform.createLoginUrl.useMutation({
    onSuccess(result) {
      if (result.uuid) {
        loginHandled.current = false;
        lastLoginMessage.current = '';
        setCount(600);
      }
    },
  });

  const startLogin = () => {
    resetLoginUrl();
    setCount(0);
    loginHandled.current = false;
    lastLoginMessage.current = '';
    lastLoginPollError.current = '';
    createLoginUrl().catch((error) => {
      toast.error('二维码生成失败', {
        description: error instanceof Error ? error.message : '请稍后重试',
      });
    });
  };

  const { data: loginResult, error: loginPollError } = trpc.platform.getLoginResult.useQuery(
    { id: loginData?.uuid ?? '' },
    {
      refetchIntervalInBackground: false,
      enabled: !!loginData?.uuid && isOpen && count > 0,
      refetchInterval: count > 0 ? 2000 : false,
      async onSuccess(result) {
        if (result.vid && result.token && !loginHandled.current) {
          loginHandled.current = true;
          const name = result.username || String(result.vid);
          try {
            await addAccount({ id: `${result.vid}`, name, token: result.token });
            onClose();
            toast.success('账号添加成功', { description: `${name}（${result.vid}）` });
            refetch();
          } catch (error) {
            toast.error('扫码成功，但账号保存失败', {
              description: error instanceof Error ? error.message : '请重新生成二维码后重试',
            });
          }
        } else if (result.message && lastLoginMessage.current !== result.message) {
          lastLoginMessage.current = result.message;
          setCount(0);
          toast.error(`登录失败：${result.message}`);
        }
      },
    },
  );

  useEffect(() => {
    if (!loginPollError || !loginData?.uuid) return;
    const message = loginPollError instanceof Error
      ? loginPollError.message
      : '登录状态查询失败，请检查网络后重新生成二维码';
    setCount(0);
    if (lastLoginPollError.current !== message) {
      lastLoginPollError.current = message;
      toast.error('登录状态查询失败', { description: message });
    }
  }, [loginPollError, loginData?.uuid]);

  useEffect(() => {
    if (!count || !isOpen) return;
    const timerId = setTimeout(() => setCount((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timerId);
  }, [count, isOpen]);

  const accounts = data?.items ?? [];
  const blockedCount = data?.blocks?.length ?? 0;

  return (
    <div className="w2r-accounts-page">
      <section className="w2r-account-intro">
        <div>
          <div className="w2r-section-kicker">ACCOUNT CENTER</div>
          <h2>微信读书账号</h2>
          <p>管理用于获取公众号文章的登录账号。登录状态和账号启用状态可在此查看。</p>
        </div>
        <Button color="primary" onPress={() => { onOpen(); startLogin(); }} endContent={<PlusIcon />}>
          添加账号
        </Button>
      </section>

      <div className="w2r-account-stats">
        <div className="w2r-stat-card">
          <span>已添加账号</span><strong>{accounts.length}</strong><small>当前保存的登录账号</small>
        </div>
        <div className="w2r-stat-card">
          <span>今日受限</span><strong>{blockedCount}</strong><small>暂时无法使用的账号</small>
        </div>
        <div className="w2r-stat-card">
          <span>运行状态</span><strong className="w2r-stat-online">账号管理正常</strong><small>可调整账号启用状态</small>
        </div>
      </div>

      <section className="w2r-account-table">
        <div className="w2r-table-heading">
          <div><h3>账号列表</h3><p>共 {accounts.length} 个账号</p></div>
          <span className="w2r-refresh-label">{isFetching ? '正在同步…' : '数据已同步'}</span>
        </div>
        <Table aria-label="微信读书账号列表" removeWrapper>
          <TableHeader>
            <TableColumn>账号 ID</TableColumn>
            <TableColumn>用户名</TableColumn>
            <TableColumn>状态</TableColumn>
            <TableColumn>最近更新</TableColumn>
            <TableColumn>管理</TableColumn>
          </TableHeader>
          <TableBody
            emptyContent={<div className="w2r-empty-state"><span>◉</span><strong>还没有添加账号</strong><p>添加微信读书账号后，即可用于公众号文章同步。</p></div>}
            isLoading={isFetching}
            loadingContent={<Spinner />}
          >
            {accounts.map((item) => {
              const isBlocked = data?.blocks?.includes(item.id);
              return (
                <TableRow key={item.id}>
                  <TableCell><span className="w2r-account-id">{item.id}</span></TableCell>
                  <TableCell><strong className="w2r-account-name">{item.name}</strong></TableCell>
                  <TableCell>
                    {isBlocked ? <Chip size="sm" color="warning" variant="flat">今日受限</Chip> : (
                      <Chip size="sm" color={statusMap[item.status].color} variant="flat">{statusMap[item.status].label}</Chip>
                    )}
                  </TableCell>
                  <TableCell>{dayjs(item.updatedAt).format('YYYY-MM-DD HH:mm')}</TableCell>
                  <TableCell>
                    <div className="w2r-account-actions">
                      <StatusDropdown value={item.status} onChange={(value) => {
                        updateAccount({ id: item.id, data: { status: value } }).then(() => {
                          toast.success('账号状态已更新');
                          refetch();
                        }).catch((error) => {
                          toast.error('账号状态更新失败', {
                            description: error instanceof Error ? error.message : '请稍后重试',
                          });
                        });
                      }} />
                      <Button size="sm" color="danger" variant="light" onPress={() => {
                        if (!window.confirm(`确定删除账号“${item.name}”吗？`)) return;
                        deleteAccount(item.id).then(() => {
                          toast.success('账号已删除');
                          refetch();
                        }).catch((error) => {
                          toast.error('账号删除失败', {
                            description: error instanceof Error ? error.message : '请稍后重试',
                          });
                        });
                      }}>删除</Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>

      <Modal isOpen={isOpen} onOpenChange={async () => {
        onOpenChange();
        await queryUtils.platform.getLoginResult.cancel();
      }} placement="center">
        <ModalContent>
          {() => (
            <>
              <ModalHeader className="w2r-qr-heading">添加微信读书账号</ModalHeader>
              <ModalBody>
                <div className="w2r-qr-content">
                  <p>使用微信扫描二维码，按提示完成微信读书登录。</p>
                  {loginData && count > 0 ? (
                    <div className="w2r-qr-frame">
                      <QRCodeSVG size={190} value={loginData.scanUrl} />
                    </div>
                  ) : isCreatingLoginUrl || (!loginData && !loginUrlError) ? (
                    <div className="w2r-qr-loading"><Spinner /> 正在生成登录二维码…</div>
                  ) : (
                    <div className="w2r-qr-expired">
                      <strong>{loginUrlError ? '二维码生成失败' : loginPollError ? '登录状态查询失败' : '二维码已失效'}</strong>
                      <span>{loginUrlError?.message || loginPollError?.message || loginResult?.message || '请重新生成二维码后扫码登录。'}</span>
                      <Button color="primary" size="sm" onPress={startLogin}>重新生成二维码</Button>
                    </div>
                  )}
                  <div className="w2r-qr-status">
                    {count > 0 ? `等待扫码 · ${count} 秒` : '请重新生成二维码继续登录'}
                  </div>
                  <div className="w2r-qr-tip">二维码仅用于本次账号授权，请勿转发给他人。</div>
                </div>
              </ModalBody>
            </>
          )}
        </ModalContent>
      </Modal>
    </div>
  );
};

export default AccountPage;

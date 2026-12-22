import { FC, useMemo } from 'react';
import { Button, Spinner } from '@nextui-org/react';
import { trpc } from '@web/utils/trpc';
import dayjs from 'dayjs';
import { useParams } from 'react-router-dom';

const ArticleList: FC = () => {
  const { id } = useParams();
  const mpId = id || '';

  const {
    data,
    fetchNextPage,
    isLoading,
    isFetchingNextPage,
    hasNextPage,
  } = trpc.article.list.useInfiniteQuery(
    { limit: 20, mpId },
    { getNextPageParam: (lastPage) => lastPage.nextCursor },
  );

  const items = useMemo(
    () =>
      data
        ? data.pages.reduce((acc, page) => [...acc, ...page.items], [] as any[])
        : [],
    [data],
  );

  if (isLoading && items.length === 0) {
    return (
      <div className="w2r-article-state">
        <Spinner size="lg" />
        <strong>正在加载文章</strong>
        <span>正在同步订阅内容，请稍候</span>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="w2r-article-empty">
        <div className="w2r-article-empty-icon">阅</div>
        <strong>这里还没有文章</strong>
        <span>添加公众号或更新订阅后，文章会显示在这里。</span>
      </div>
    );
  }

  return (
    <section className="w2r-article-list" aria-label="文章列表">
      <div className="w2r-article-list-head">
        <div>
          <div className="w2r-section-kicker">LATEST CONTENT</div>
          <h2>文章</h2>
        </div>
        <span className="w2r-article-count">{items.length} 篇已加载</span>
      </div>

      <div className="w2r-article-items">
        {items.map((item) => {
          const publishTimestamp = Number(item.publishTime);
          const hasValidPublishTime =
            Number.isFinite(publishTimestamp) &&
            publishTimestamp > 0 &&
            publishTimestamp <= 8.64e12;

          return (
          <article className="w2r-article-row" key={item.id}>
            <div className="w2r-article-marker" aria-hidden="true">
              <span />
            </div>
            <div className="w2r-article-copy">
              <a
                className="w2r-article-title"
                href={`https://mp.weixin.qq.com/s/${item.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {item.title || '未命名文章'}
              </a>
              <div className="w2r-article-meta">
                <time
                  dateTime={
                    hasValidPublishTime
                      ? new Date(publishTimestamp * 1000).toISOString()
                      : undefined
                  }
                >
                  {hasValidPublishTime
                    ? dayjs(publishTimestamp * 1e3).format('YYYY年MM月DD日 HH:mm')
                    : '发布时间未知'}
                </time>
                <span>微信公众号文章</span>
              </div>
            </div>
            <a
              className="w2r-article-open"
              href={`https://mp.weixin.qq.com/s/${item.id}`}
              target="_blank"
              rel="noreferrer"
              aria-label="在微信中打开文章"
            >
              ↗
            </a>
          </article>
          );
        })}
      </div>

      <div className="w2r-article-pagination">
        {hasNextPage ? (
          <Button
            className="w2r-load-more"
            variant="flat"
            isDisabled={isFetchingNextPage}
            isLoading={isFetchingNextPage}
            onPress={() => fetchNextPage()}
          >
            {isFetchingNextPage ? '正在加载' : '加载更多文章'}
          </Button>
        ) : (
          <span>已经到底了 · 共加载 {items.length} 篇文章</span>
        )}
      </div>
    </section>
  );
};

export default ArticleList;

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConfigurationType } from '@server/configuration';
import { defaultCount, statusMap } from '@server/constants';
import { PrismaService } from '@server/prisma/prisma.service';
import { TRPCError, initTRPC } from '@trpc/server';
import Axios, { AxiosInstance } from 'axios';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

dayjs.extend(utc);
dayjs.extend(timezone);

/**
 * 读书账号每日小黑屋
 */
const blockedAccountsMap = new Map<string, string[]>();

// Ignore delayed responses from an account session that has since been replaced.
function getRequestAccountToken(headers: any): string {
  const authorization =
    headers?.get?.('Authorization') ??
    headers?.Authorization ??
    headers?.authorization;
  return String(authorization || '').replace(/^Bearer\s+/i, '');
}

@Injectable()
export class TrpcService {
  trpc = initTRPC.create();
  publicProcedure = this.trpc.procedure;
  protectedProcedure = this.trpc.procedure.use(({ ctx, next }) => {
    const errorMsg = (ctx as any).errorMsg;
    if (errorMsg) {
      throw new TRPCError({ code: 'UNAUTHORIZED', message: errorMsg });
    }
    return next({ ctx });
  });
  router = this.trpc.router;
  mergeRouters = this.trpc.mergeRouters;
  request: AxiosInstance;
  updateDelayTime = 60;

  private readonly logger = new Logger(this.constructor.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly configService: ConfigService,
  ) {
    const { url } =
      this.configService.get<ConfigurationType['platform']>('platform')!;
    this.updateDelayTime =
      this.configService.get<ConfigurationType['feed']>(
        'feed',
      )!.updateDelayTime;

    // Cookie renewal, session verification and the WeRead API request can run
    // sequentially, so allow enough time for the complete bridge operation.
    this.request = Axios.create({ baseURL: url, timeout: 120 * 1e3 });

    this.request.interceptors.response.use(
      async (response) => {
        // The local WeChat2RSS bridge returns refreshed WeRead cookies on successful
        // account requests. Persist them so renewal survives container restarts.
        const requestHeaders = response.config.headers as any;
        const accountId = requestHeaders?.get?.('xid') ?? requestHeaders?.xid;
        const requestToken = getRequestAccountToken(requestHeaders);
        const refreshedCookie = response.headers['x-wechat2rss-cookie'];
        if (accountId && requestToken && refreshedCookie) {
          try {
            // Only persist this response if the account still has the exact
            // token used to make the request. A delayed old-session response
            // must never overwrite a newer QR login.
            const result = await this.prismaService.account.updateMany({
              where: { id: String(accountId), token: requestToken },
              data: { token: decodeURIComponent(String(refreshedCookie)) },
            });
            if (result.count === 0) {
              this.logger.debug(`忽略账号（${String(accountId)}）旧会话返回的 Cookie`);
            }
          } catch (error) {
            this.logger.error('保存自动续期后的微信读书 Cookie 失败', error);
          }
        }
        return response;
      },
      async (error) => {
        this.logger.log('error: ', error);
        const errMsg = String(error.response?.data?.message || error.message || '');
        const requestHeaders = error.config?.headers as any;
        const id = requestHeaders?.get?.('xid') ?? requestHeaders?.xid;
        const requestToken = getRequestAccountToken(requestHeaders);
        const status = Number(error.response?.status || 0);
        const responseData = error.response?.data || {};
        const wereadCode = Number(responseData.wereadCode ?? responseData.errorCode ?? responseData.code ?? 0);

        if (errMsg.includes('WeReadError401')) {
          // A delayed 401 from an old session must not invalidate a new QR login.
          if (id && requestToken) {
            const result = await this.prismaService.account.updateMany({
              where: { id: String(id), token: requestToken },
              data: { status: statusMap.INVALID },
            });
            if (result.count > 0) {
              this.logger.error(`账号（${id}）登录失效，已禁用`);
              await this.invalidatePlatformAccountSession(String(id));
            } else {
              this.logger.log(`忽略账号（${id}）旧会话返回的登录失效响应`);
            }
          } else {
            this.logger.error('收到无法确认所属会话的登录失效响应，未修改账号状态');
          }
        } else if (
          status === 403 ||
          status === 429 ||
          wereadCode === -2041 ||
          errMsg.includes('WeReadError403') ||
          errMsg.includes('WeReadError429') ||
          errMsg.includes('安全验证')
        ) {
          if (id && requestToken) {
            const reason = wereadCode === -2041 || errMsg.includes('安全验证')
              ? '安全验证'
              : status === 403 || errMsg.includes('WeReadError403')
                ? 'HTTP 403'
                : 'HTTP 429 / 请求频率限制';
            await this.blockAccountForToday(String(id), requestToken, reason);
          } else {
            this.logger.error('收到无法确认所属账号的 403/429/安全验证响应，停止重试');
          }
        } else if (errMsg.includes('WeReadError400')) {
          this.logger.error(`账号（${id || '未知'}）处理请求参数出错`);
          this.logger.error('WeReadError400: ', errMsg);
          // 10s 后重试
          await new Promise((resolve) => setTimeout(resolve, 10 * 1e3));
        } else {
          this.logger.error("Can't handle this error: ", errMsg);
        }

        return Promise.reject(error);
      },
    );
  }

  async invalidatePlatformAccountSession(accountId: string) {
    try {
      await this.request.post(
        '/api/v2/internal/accounts/invalidate',
        {},
        { headers: { xid: accountId }, timeout: 5 * 1e3 },
      );
    } catch (error) {
      // Database changes remain authoritative; an unavailable bridge will
      // reject stale cache entries by cookie/epoch on the next account request.
      this.logger.warn(`清理账号（${accountId}）的微信读书会话缓存失败`, error);
    }
  }

  removeBlockedAccount = (vid: string) => {
    const today = this.getTodayDate();

    const blockedAccounts = blockedAccountsMap.get(today);
    if (Array.isArray(blockedAccounts)) {
      const newBlockedAccounts = blockedAccounts.filter((id) => id !== vid);
      blockedAccountsMap.set(today, newBlockedAccounts);
    }
  };

  private getTodayDate() {
    return dayjs.tz(new Date(), 'Asia/Shanghai').format('YYYY-MM-DD');
  }

  private async blockAccountForToday(accountId: string, requestToken: string, reason: string) {
    // Ignore a delayed response from an account session that has since been replaced.
    const currentAccount = await this.prismaService.account.findFirst({
      where: { id: accountId, token: requestToken },
      select: { id: true },
    });
    if (!currentAccount) {
      this.logger.log(`忽略账号（${accountId}）旧会话返回的限制响应`);
      return;
    }

    const today = this.getTodayDate();
    const blockedAccounts = blockedAccountsMap.get(today) || [];
    if (!blockedAccounts.includes(accountId)) blockedAccounts.push(accountId);
    blockedAccountsMap.set(today, blockedAccounts);
    this.logger.error(`账号（${accountId}）触发${reason}，已停止该账号今天的后续请求`);
  }

  getBlockedAccountIds() {
    const today = this.getTodayDate();
    for (const date of blockedAccountsMap.keys()) {
      if (date !== today) blockedAccountsMap.delete(date);
    }
    const disabledAccounts = blockedAccountsMap.get(today) || [];
    this.logger.debug('disabledAccounts: ', disabledAccounts);
    return disabledAccounts.filter(Boolean);
  }

  private async getAvailableAccount() {
    const disabledAccounts = this.getBlockedAccountIds();
    const account = await this.prismaService.account.findMany({
      where: {
        status: statusMap.ENABLE,
        NOT: {
          id: { in: disabledAccounts },
        },
      },
      take: 10,
    });

    if (!account || account.length === 0) {
      throw new Error('暂无可用读书账号!');
    }

    return account[Math.floor(Math.random() * account.length)];
  }

  async getMpArticles(mpId: string, page = 1, retryCount = 3) {
    const account = await this.getAvailableAccount();

    try {
      const res = await this.request
        .get<
          {
            id: string;
            title: string;
            picUrl: string;
            publishTime: number;
            latestOnly?: boolean;
          }[]
        >(`/api/v2/platform/mps/${mpId}/articles`, {
          headers: {
            xid: account.id,
            Authorization: `Bearer ${account.token}`,
          },
          params: {
            page,
          },
        })
        .then((res) => res.data)
        .then((res) => {
          this.logger.log(
            `getMpArticles(${mpId}) page: ${page} articles: ${res.length}`,
          );
          return res;
        });
      return res;
    } catch (err) {
      const status = Number((err as any)?.response?.status || (err as any)?.status || 0);
      const responseData = (err as any)?.response?.data || {};
      const code = Number(responseData.wereadCode ?? responseData.errorCode ?? responseData.code ?? (err as any)?.wereadCode ?? 0);
      const message = String(responseData.message || (err as any)?.message || '');
      const authenticationExpired =
        status === 401 ||
        [401, -2012, -2010, -2013].includes(code) ||
        message.includes('WeReadError401');
      if (authenticationExpired) {
        // A 401 is a terminal result for this account session. The response
        // interceptor has already invalidated the matching DB session; do not
        // recursively select another account for the same article request.
        this.logger.error(`账号（${account.id}）认证失败，本轮采集停止，不再重试或轮换账号`);
        throw err;
      }
      const securityOrRateLimit =
        status === 403 ||
        status === 429 ||
        code === -2041 ||
        message.includes('WeReadError403') ||
        message.includes('WeReadError429') ||
        message.includes('安全验证');
      if (securityOrRateLimit) {
        const reason = code === -2041 || message.includes('安全验证')
          ? '安全验证'
          : status === 403 || message.includes('WeReadError403')
            ? 'HTTP 403'
            : 'HTTP 429 / 请求频率限制';
        await this.blockAccountForToday(account.id, account.token, reason);
        // Do not retry this account or rotate into another account for the same
        // blocked operation; the next scheduled cycle can try an eligible account.
        throw err;
      }
      this.logger.error(`retry(${4 - retryCount}) getMpArticles  error: `, err);
      if (retryCount > 0) {
        return this.getMpArticles(mpId, page, retryCount - 1);
      } else {
        throw err;
      }
    }
  }

  async refreshMpArticlesAndUpdateFeed(mpId: string, page = 1) {
    const articles = await this.getMpArticles(mpId, page);

    if (articles.length > 0) {
      // Upsert on every database provider so existing records with an
      // unknown publishTime can be repaired by the next successful refresh.
      const inserts = articles.map(({ id, picUrl, publishTime, title }) => {
        const normalizedPublishTime =
          Number.isFinite(Number(publishTime)) && Number(publishTime) > 0
            ? Math.floor(Number(publishTime))
            : 0;
        return this.prismaService.article.upsert({
          create: {
            id,
            mpId,
            picUrl: picUrl || '',
            publishTime: normalizedPublishTime,
            title: title || '',
          },
          update: {
            title: title || '',
            picUrl: picUrl || '',
            // Do not replace a valid stored date with an unknown upstream value.
            ...(normalizedPublishTime > 0
              ? { publishTime: normalizedPublishTime }
              : {}),
          },
          where: { id },
        });
      });
      const results = await this.prismaService.$transaction(inserts);

      this.logger.debug(
        `refreshMpArticlesAndUpdateFeed create results: ${JSON.stringify(results)}`,
      );
    }

    // The WeRead cover endpoint is a supported fallback when the legacy
    // paginated endpoint returns -2041. It exposes only the newest article,
    // so do not launch an impossible history crawl for this feed.
    const latestOnly = articles.some((article: any) => article.latestOnly === true);
    // 如果文章数量小于 defaultCount，则认为没有更多历史文章
    const hasHistory = latestOnly ? 0 : articles.length < defaultCount ? 0 : 1;

    await this.prismaService.feed.update({
      where: { id: mpId },
      data: {
        syncTime: Math.floor(Date.now() / 1e3),
        hasHistory,
      },
    });

    return { hasHistory };
  }

  inProgressHistoryMp = {
    id: '',
    page: 1,
  };

  private historyTaskToken = 0;
  private historyTaskRunning = false;

  async getHistoryMpArticles(mpId: string) {
    // An empty ID is the UI's stop command. Invalidate the current task so
    // its finally block cannot clear the state of a newer task.
    if (!mpId) {
      if (this.inProgressHistoryMp.id) {
        this.historyTaskToken++;
        this.inProgressHistoryMp = {
          id: '',
          page: 1,
        };
        this.logger.log('History article sync stop requested');
      }
      return;
    }

    // A stopped task may still be finishing its current network request.
    // Do not start another crawl until that request has settled.
    if (this.historyTaskRunning) {
      this.logger.log(
        `getHistoryMpArticles(${mpId}) skipped; another history task is still settling`,
      );
      return;
    }

    this.historyTaskRunning = true;
    const taskToken = ++this.historyTaskToken;
    this.inProgressHistoryMp = {
      id: mpId,
      page: 1,
    };

    try {
      const feed = await this.prismaService.feed.findFirstOrThrow({
        where: {
          id: mpId,
        },
      });

      const unknownPublishTimeCount = await this.prismaService.article.count({
        where: { mpId, publishTime: 0 },
      });

      // A completed history crawl normally has nothing left to do. If older
      // records still have unknown dates, revisit pages from the beginning
      // and repair them using the normalized upstream timestamps.
      const repairingUnknownPublishTimes = unknownPublishTimeCount > 0;
      if (feed.hasHistory === 0 && !repairingUnknownPublishTimes) {
        this.logger.log(`getHistoryMpArticles(${mpId}) has no history or unknown dates`);
        return;
      }

      const total = await this.prismaService.article.count({
        where: { mpId },
      });

      // Repair mode revisits the newest page first; ordinary history mode
      // continues after all pages already stored locally.
      let page = repairingUnknownPublishTimes
        ? 1
        : Math.floor(total / defaultCount) + 1;
      if (repairingUnknownPublishTimes) {
        this.logger.log(
          `getHistoryMpArticles(${mpId}) repairing ${unknownPublishTimeCount} articles with unknown publish times`,
        );
      }

      // 最多尝试一千次
      let i = 1e3;
      while (i-- > 0 && taskToken === this.historyTaskToken) {
        this.inProgressHistoryMp.page = page;

        const { hasHistory } = await this.refreshMpArticlesAndUpdateFeed(
          mpId,
          page,
        );

        if (taskToken !== this.historyTaskToken) {
          this.logger.log(
            `getHistoryMpArticles(${mpId}) stopped after current page`,
          );
          break;
        }

        if (repairingUnknownPublishTimes) {
          const remainingUnknown = await this.prismaService.article.count({
            where: { mpId, publishTime: 0 },
          });
          if (remainingUnknown === 0) {
            this.logger.log(
              `getHistoryMpArticles(${mpId}) repaired all article publication times`,
            );
            break;
          }
        }

        if (hasHistory < 1) {
          this.logger.log(
            `getHistoryMpArticles(${mpId}) has no history, break`,
          );
          break;
        }

        page++;
        await new Promise((resolve) =>
          // Manual history backfill is intentionally slow: at least five
          // minutes between pages to avoid bursty WeRead traffic.
          setTimeout(resolve, 5 * 60 * 1e3),
        );
      }
    } catch (error) {
      this.logger.error(`getHistoryMpArticles(${mpId}) failed`, error);
    } finally {
      this.historyTaskRunning = false;
      // A stopped task must not overwrite progress belonging to a newer task.
      if (taskToken === this.historyTaskToken) {
        this.inProgressHistoryMp = {
          id: '',
          page: 1,
        };
      }
    }
  }

  isRefreshAllMpArticlesRunning = false;

  async refreshAllMpArticlesAndUpdateFeed() {
    if (this.isRefreshAllMpArticlesRunning) {
      this.logger.log('refreshAllMpArticlesAndUpdateFeed is running');
      return;
    }
    const mps = await this.prismaService.feed.findMany();
    this.isRefreshAllMpArticlesRunning = true;
    try {
      for (const { id } of mps) {
        await this.refreshMpArticlesAndUpdateFeed(id);

        await new Promise((resolve) =>
          setTimeout(resolve, this.updateDelayTime * 1e3),
        );
      }
    } finally {
      this.isRefreshAllMpArticlesRunning = false;
    }
  }

  async getMpInfo(url: string) {
    url = url.trim();
    const account = await this.getAvailableAccount();

    return this.request
      .post<
        {
          id: string;
          cover: string;
          name: string;
          intro: string;
          updateTime: number;
        }[]
      >(
        `/api/v2/platform/wxs2mp`,
        { url },
        {
          headers: {
            xid: account.id,
            Authorization: `Bearer ${account.token}`,
          },
        },
      )
      .then((res) => res.data);
  }

  async createLoginUrl() {
    return this.request
      .get<{
        uuid: string;
        scanUrl: string;
      }>(`/api/v2/login/platform`)
      .then((res) => res.data);
  }

  async getLoginResult(id: string) {
    return this.request
      .get<{
        message: string;
        vid?: number;
        token?: string;
        username?: string;
      }>(`/api/v2/login/platform/${id}`, { timeout: 180 * 1e3 })
      .then((res) => res.data);
  }
}

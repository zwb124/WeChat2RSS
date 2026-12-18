# syntax=docker/dockerfile:1.7

# We build the archived upstream application at a fixed tag so this repository
# only needs to maintain the deployment/build layer.
ARG WEWE_RSS_VERSION=v2.6.1

FROM node:20.16.0-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install --global pnpm@8.15.4

FROM base AS build
ARG WEWE_RSS_VERSION
RUN apk add --no-cache git
WORKDIR /usr/src
RUN git clone --depth 1 --branch "${WEWE_RSS_VERSION}" https://github.com/cooderl/wewe-rss.git app
WORKDIR /usr/src/app
RUN node --input-type=module -e '
import fs from "node:fs";
const trpc = "apps/server/src/trpc/trpc.service.ts";
let s = fs.readFileSync(trpc, "utf8");
const oldInterceptor = `    this.request.interceptors.response.use(
      (response) => {
        return response;
      },`;
const newInterceptor = `    this.request.interceptors.response.use(
      async (response) => {
        // Persist the refreshed WeRead Cookie returned by the local bridge.
        const accountId = (response.config.headers as any)?.xid;
        const refreshedCookie = response.headers["x-wechat2rss-cookie"];
        if (accountId && refreshedCookie) {
          try {
            await this.prismaService.account.update({
              where: { id: String(accountId) },
              data: { token: decodeURIComponent(String(refreshedCookie)) },
            });
          } catch (error) {
            this.logger.error("保存自动续期后的微信读书 Cookie 失败", error);
          }
        }
        return response;
      },`;
if (!s.includes(oldInterceptor)) throw new Error("Could not locate expected TrpcService response interceptor");
fs.writeFileSync(trpc, s.replace(oldInterceptor, newInterceptor));
const page = "apps/web/src/pages/accounts/index.tsx";
s = fs.readFileSync(page, "utf8");
const oldPoll = `      refetchIntervalInBackground: false,
      enabled: !!loginData?.uuid,`;
const newPoll = `      refetchIntervalInBackground: false,
      enabled: !!loginData?.uuid,
      refetchInterval: (data) => (data?.vid && data?.token) || data?.message ? false : 2000,`;
if (!s.includes(oldPoll)) throw new Error("Could not locate expected login polling options");
fs.writeFileSync(page, s.replace(oldPoll, newPoll));
'
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
RUN pnpm run -r build
RUN pnpm deploy --filter=server --prod /app-sqlite
RUN cd /app-sqlite && rm -rf ./prisma && mv prisma-sqlite prisma && pnpm exec prisma generate

FROM node:20.16.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    SERVER_ORIGIN_URL="" \
    MAX_REQUEST_PER_MINUTE=60 \
    AUTH_CODE="" \
    PLATFORM_URL="http://127.0.0.1:4100" \
    DATABASE_URL="file:../data/wewe-rss.db" \
    DATABASE_TYPE=sqlite \
    FEED_MODE=fulltext \
    TZ=Asia/Shanghai

RUN apk add --no-cache tzdata && mkdir -p /app/data
COPY --from=build /app-sqlite /app
COPY platform-bridge.mjs /opt/wechat2rss/platform-bridge.mjs
COPY start.sh /app/start.sh
RUN chmod +x ./docker-bootstrap.sh ./start.sh && node --check /opt/wechat2rss/platform-bridge.mjs

EXPOSE 4000
VOLUME ["/app/data"]
CMD ["./start.sh"]

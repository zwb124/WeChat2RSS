# syntax=docker/dockerfile:1.7

ARG APP_SOURCE_VERSION=v2.6.1

FROM node:20.16.0-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install --global pnpm@8.15.4

FROM base AS build
ARG APP_SOURCE_VERSION
RUN apk add --no-cache git
WORKDIR /usr/src
RUN git clone --depth 1 --branch "${APP_SOURCE_VERSION}" https://github.com/cooderl/wewe-rss.git app
WORKDIR /usr/src/app
RUN --mount=type=bind,source=.,target=/tmp/deploy,ro node --input-type=module -e "import fs from 'node:fs'; const trpc='apps/server/src/trpc/trpc.service.ts'; let s=fs.readFileSync(trpc,'utf8'); const oldInterceptor='    this.request.interceptors.response.use(\\n      (response) => {\\n        return response;\\n      },'; const newInterceptor='    this.request.interceptors.response.use(\\n      async (response) => {\\n        const accountId = (response.config.headers as any)?.xid;\\n        const refreshedCookie = response.headers[\\\"x-wechat2rss-cookie\\\"];\\n        if (accountId && refreshedCookie) {\\n          try { await this.prismaService.account.update({ where: { id: String(accountId) }, data: { token: decodeURIComponent(String(refreshedCookie)) } }); }\\n          catch (error) { this.logger.error(\\\"保存自动续期后的微信读书 Cookie 失败\\\", error); }\\n        }\\n        return response;\\n      },'; if(!s.includes(oldInterceptor)) throw new Error('TrpcService interceptor anchor not found'); fs.writeFileSync(trpc,s.replace(oldInterceptor,newInterceptor)); const page='apps/web/src/pages/accounts/index.tsx'; s=fs.readFileSync(page,'utf8'); const oldPoll='      refetchIntervalInBackground: false,\\n      enabled: !!loginData?.uuid,'; const newPoll=oldPoll+'\\n      refetchInterval: (data) => (data?.vid && data?.token) || data?.message ? false : 2000,'; if(!s.includes(oldPoll)) throw new Error('Login polling anchor not found'); fs.writeFileSync(page,s.replace(oldPoll,newPoll));"
RUN --mount=type=bind,source=.,target=/tmp/deploy,ro node /tmp/deploy/patches/brand-and-ui.mjs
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
    DATABASE_URL="file:../data/wechat2rss.db" \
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

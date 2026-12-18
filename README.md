# WeChat2RSS

将微信公众号文章转换为 RSS。项目基于 [WeWe RSS](https://github.com/cooderl/wewe-rss) v2.6.1，并在 Docker 镜像中加入本地微信读书登录与 Cookie 自动续期桥接服务。

## 当前版本

- 应用上游：WeWe RSS v2.6.1
- 数据库：SQLite（单容器）
- RSS：全文模式
- 镜像架构：linux/amd64、linux/arm64
- 容器端口：4000
- 数据目录：/app/data
- 微信读书认证：本地扫码登录，直接访问微信读书接口

> 上游 WeWe RSS 已归档。本项目固定使用 v2.6.1，并维护独立的部署层与认证桥接层，不会自动追踪上游变更。

## 快速启动

先创建持久化目录，并替换授权码：

```bash
mkdir -p ./wechat2rss-data

docker run -d \
  --name wechat2rss \
  --restart unless-stopped \
  -p 4000:4000 \
  -e TZ=Asia/Shanghai \
  -e DATABASE_TYPE=sqlite \
  -e AUTH_CODE='请替换为你自己的随机授权码' \
  -e FEED_MODE=fulltext \
  -e SERVER_ORIGIN_URL='https://你的域名' \
  -v "$(pwd)/wechat2rss-data:/app/data" \
  ghcr.io/zwb124/wechat2rss:latest
```

如果暂时不通过域名访问，可先将 `SERVER_ORIGIN_URL` 设置为 `http://服务器IP:4000`。若通过 Nginx 反向代理，请将其设置为最终对外访问的 HTTPS 地址，并把 Nginx 上游指向本机的 4000 端口。

首次启动后访问 `http://服务器IP:4000`，进入账号管理，点击添加账号并使用微信扫码登录；然后在公众号源中粘贴一篇该公众号的微信文章分享链接完成订阅。

## 登录与自动续期

- 扫码流程由容器内的本地桥接服务直接请求 `weread.qq.com`，不再使用上游默认的第三方登录中转服务。
- 登录成功后，微信读书 Cookie 保存在现有 SQLite 账号记录中，随数据目录持久化。
- 从旧版升级到直连认证版后，已有账号保存的是旧中转服务 Token，需要在账号管理中重新扫码一次；同一微信读书账号会覆盖更新原账号凭证，无需重新添加公众号。
- 采集请求会按需调用微信读书 `/web/login/renewal` 续期接口，并通过 `/web/shelf/sync` 验证登录态。
- 续期返回的新 Cookie 会写回 SQLite；容器重启后仍可继续使用。
- 如果微信读书撤销了长期刷新凭证、要求重新验证或修改接口，仍可能需要重新扫码。自动续期不能保证永久登录。
- 登录 Cookie 属于敏感凭证，请勿公开数据目录、数据库备份或容器日志。

## 常用环境变量

| 变量 | 说明 |
| --- | --- |
| `DATABASE_TYPE` | 固定使用 `sqlite` |
| `DATABASE_URL` | 默认 `file:../data/wewe-rss.db`，一般无需修改 |
| `AUTH_CODE` | 管理接口授权码，请自行设置强随机值 |
| `FEED_MODE` | 设置为 `fulltext` 输出全文 |
| `SERVER_ORIGIN_URL` | 对外访问地址，用于生成 RSS 中的完整链接 |
| `TZ` | 时区，建议 `Asia/Shanghai` |
| `CRON_EXPRESSION` | 定时更新 Cron，默认沿用上游设置 |
| `UPDATE_DELAY_TIME` | 连续更新延迟秒数，默认沿用上游设置 |

## 数据备份

所有账号 Cookie、订阅源和文章数据保存在宿主机映射目录 `./wechat2rss-data`。备份时建议先停止容器，再复制该目录：

```bash
docker stop wechat2rss
cp -a ./wechat2rss-data ./wechat2rss-data-backup
docker start wechat2rss
```

## 架构与构建

GitHub Actions 构建并推送 `linux/amd64` 和 `linux/arm64` 镜像。发布后可使用：

- `ghcr.io/zwb124/wechat2rss:latest`
- `ghcr.io/zwb124/wechat2rss:vX.Y.Z`

## 重要说明

1. 微信读书公众号列表、文章及登录续期使用的是微信读书网页端接口，并非腾讯为第三方 RSS 服务提供的稳定公开 API；接口变化、频率限制或风控都可能影响服务。
2. 请控制请求频率和公众号添加频率，不要进行大规模抓取。
3. 全文模式会增加抓取和 RSS 响应的资源消耗。
4. 请遵守微信公众号内容版权、平台条款及当地法律法规。

## 上游与许可

本项目基于 [cooderl/wewe-rss](https://github.com/cooderl/wewe-rss) v2.6.1。上游应用按其 MIT License 分发；本仓库包含的桥接代码和构建配置请以仓库 LICENSE 及各文件说明为准。

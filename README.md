# WeChat2RSS

将微信公众号文章转换为 RSS，基于 [WeWe RSS](https://github.com/cooderl/wewe-rss) 构建的 Docker 部署项目。

## 当前版本

- 应用上游：WeWe RSS v2.6.1
- 数据库：SQLite（单容器）
- RSS：全文模式
- 镜像架构：linux/amd64、linux/arm64
- 容器端口：4000
- 数据目录：/app/data

> 上游 WeWe RSS 已归档。本项目当前以固定版本构建，不会自动追踪上游变更。项目主要提供可重复构建的多架构镜像和简化部署配置；上游应用功能及其兼容性仍受原项目限制。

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

首次启动后访问 `http://服务器IP:4000`，进入账号管理，使用微信读书扫码登录；然后在公众号源中粘贴一篇该公众号的微信文章分享链接完成订阅。扫码登录时不要勾选“24小时后自动退出”。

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

所有账号、订阅源和文章数据保存在宿主机映射目录 `./wechat2rss-data`。备份时建议先停止容器，再复制该目录：

```bash
docker stop wechat2rss
cp -a ./wechat2rss-data ./wechat2rss-data-backup
docker start wechat2rss
```

## 架构与构建

GitHub Actions 会构建并推送 `linux/amd64` 和 `linux/arm64` 镜像。发布后可使用：

- `ghcr.io/zwb124/wechat2rss:latest`
- `ghcr.io/zwb124/wechat2rss:vX.Y.Z`

## 重要说明

1. 微信公众号内容获取依赖微信读书账号及上游实现，平台策略变化可能导致登录或抓取失效。
2. 上游 README 说明，部分请求会经由 `weread.111965.xyz` 转发。该服务属于第三方依赖；使用前请自行评估隐私和可用性，不应将本项目理解为所有请求都只在本机完成。
3. 添加公众号过于频繁可能触发平台风控。请控制添加频率，遇到限制时按上游建议等待恢复。
4. 全文模式会增加抓取和 RSS 响应的资源消耗。
5. 请遵守微信公众号内容版权、平台条款及当地法律法规。

## 上游与许可

本项目的应用功能来自 [cooderl/wewe-rss](https://github.com/cooderl/wewe-rss)，当前固定使用 v2.6.1。请同时阅读上游项目说明及其 MIT License。本仓库的 Docker 构建配置仅用于打包和部署上游应用。

# OpenClaw Meet Webhook Server

接收 Chrome 插件推送的会议字幕，调用 AI 生成结构化会议纪要，推送到 Telegram。

## 安装

```bash
cd webhook-server
npm install
```

## 配置

```bash
cp .env.example .env
# 编辑 .env 填入实际的 API Key 和 Telegram Bot Token
```

## 运行

```bash
npm start
# 或开发模式（自动重启）
npm run dev
```

## API

### POST /webhook/transcript

接收会议字幕数据，后台异步处理生成纪要。

```json
{
  "source": "openclaw-meet",
  "platform": "google-meet",
  "title": "Weekly Standup",
  "startTime": "2026-03-10T06:00:00Z",
  "endTime": "2026-03-10T06:30:00Z",
  "transcript": "完整字幕文本...",
  "duration": 1800
}
```

响应：`{ "status": "received", "message": "Processing transcript..." }`

### GET /health

健康检查：`{ "status": "ok" }`

## 认证

设置 `WEBHOOK_SECRET` 环境变量后，请求需带 `X-OpenClaw-Secret` header。

## 部署

```bash
# PM2
pm2 start server.js --name openclaw-meet-webhook

# 或 Docker
# TODO: add Dockerfile
```

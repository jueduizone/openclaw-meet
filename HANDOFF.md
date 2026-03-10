# 交接任务：OpenClaw Meet Chrome 插件开发

## 背景
Ian 需要一个 Chrome 插件，在参加 Google Meet / Zoom / Teams 会议时，
自动捕获字幕，会后自动发送给 OpenClaw 进行 AI 会议纪要整理。

## 已有工作（牛马侠已完成初稿）
- 路径：`~/Projects/openclaw-meet/`
- 已有文件：manifest.json、background.js、content/meet.js、content/zoom.js、content/teams.js、popup.html/js、options.html/js
- 已 git init 并 commit

## 核心问题：Claude Code 连不上 Anthropic API（网络问题）
需要配置 Claude Code 走 zenmux 代理：
- 设置环境变量 `ANTHROPIC_BASE_URL` 和 `ANTHROPIC_API_KEY` 指向 zenmux
- zenmux 配置在 OpenClaw config 里（`~/.openclaw/config.json` 或类似路径）

## 开发任务
1. **配置 Claude Code 走 zenmux**（先解决网络问题）
2. **用 Claude Code 完善插件**，重点：
   - Google Meet 字幕选择器需要实测调整（Meet DOM 经常变动）
   - 图标美化（当前是纯色占位图）
   - 测试各平台字幕捕获是否正常
3. **OpenClaw webhook 接收端**：
   - 收到 transcript POST 后，调用 AI 整理成结构化纪要
   - 推送结果到 Ian 的 Telegram
4. **发布为 OpenClaw Skill**（可选，发到 ClawHub）

## Webhook Payload 格式
```json
{
  "source": "openclaw-meet",
  "platform": "google-meet",
  "title": "会议标题",
  "startTime": "ISO timestamp",
  "endTime": "ISO timestamp",
  "transcript": "完整字幕文本",
  "duration": 3600
}
```

## 参考资料
- 类似开源项目：https://github.com/vivek-nexus/transcriptonic
- 类似项目：https://github.com/recallai/chrome-recording-transcription-extension

## 联系
完成后通知牛马侠（work agent），由我转告 Ian。

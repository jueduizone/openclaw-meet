import express from 'express';
import OpenAI from 'openai';

const app = express();
app.use(express.json({ limit: '5mb' }));

const PORT = process.env.PORT || 3000;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || '';

// AI 配置
const ai = new OpenAI({
  apiKey: process.env.AI_API_KEY || 'ak-9e4757e086036058f5e95f13d89d188d41559e8a39488a232b8d66f8dcb69679',
  baseURL: process.env.AI_BASE_URL || 'https://api.commonstack.ai/v1',
});
const AI_MODEL = process.env.AI_MODEL || 'zai-org/glm-5';

// Telegram 配置
const TG_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

// ─── 认证中间件 ───
function authMiddleware(req, res, next) {
  if (WEBHOOK_SECRET) {
    const provided = req.headers['x-openclaw-secret'];
    if (provided !== WEBHOOK_SECRET) {
      return res.status(401).json({ error: 'Invalid secret' });
    }
  }
  next();
}

// ─── 健康检查 ───
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'openclaw-meet-webhook' });
});

// ─── 接收字幕 ───
app.post('/webhook/transcript', authMiddleware, async (req, res) => {
  const { source, platform, title, startTime, endTime, transcript, duration } = req.body;

  if (!transcript || transcript.trim().length === 0) {
    return res.status(400).json({ error: 'Empty transcript' });
  }

  console.log(`[${new Date().toISOString()}] Received transcript: ${title} (${platform}, ${duration}s, ${transcript.length} chars)`);

  // 立即响应，后台处理
  res.json({ status: 'received', message: 'Processing transcript...' });

  try {
    const minutes = await generateMeetingMinutes({ title, platform, startTime, endTime, transcript, duration });
    console.log(`[${new Date().toISOString()}] Meeting minutes generated for: ${title}`);

    if (TG_BOT_TOKEN && TG_CHAT_ID) {
      await sendTelegram(minutes, title);
      console.log(`[${new Date().toISOString()}] Sent to Telegram`);
    } else {
      console.log(`[${new Date().toISOString()}] Telegram not configured, printing minutes:\n${minutes}`);
    }
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Error processing transcript:`, err.message);
  }
});

// ─── AI 会议纪要生成 ───
async function generateMeetingMinutes({ title, platform, startTime, endTime, transcript, duration }) {
  const durationMin = Math.round(duration / 60);

  const prompt = `你是一个专业的会议纪要助手。请根据以下会议字幕内容，整理出结构化的会议纪要。

## 会议信息
- 标题：${title}
- 平台：${platform}
- 时间：${startTime} ~ ${endTime}
- 时长：${durationMin} 分钟

## 字幕原文
${transcript}

## 输出要求
请用以下格式输出（中文）：

### 📋 会议摘要
（2-3 句话概述会议主要内容）

### 👥 参与者
（从字幕中识别出的发言者列表，如果无法识别则写"无法从字幕中识别"）

### 🎯 关键决策
- （逐条列出会议中做出的决策）

### ✅ Action Items
- [ ] （待办事项 + 负责人，如果能识别的话）

### 📝 讨论要点
- （按主题归类的讨论要点）

如果字幕内容太短或质量太差无法整理，直接说明情况。`;

  const response = await ai.chat.completions.create({
    model: AI_MODEL,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.3,
    max_tokens: 4000,
  });

  return response.choices[0].message.content;
}

// ─── Telegram 推送 ───
async function sendTelegram(text, title) {
  const header = `🦞 <b>OpenClaw Meet · ${escapeHtml(title)}</b>\n\n`;
  const fullText = header + escapeHtml(text);

  // Telegram 消息限制 4096 字符，超长需分段
  const maxLen = 4000;
  const chunks = [];

  if (fullText.length <= maxLen) {
    chunks.push(fullText);
  } else {
    chunks.push(fullText.substring(0, maxLen));
    let remaining = fullText.substring(maxLen);
    while (remaining.length > 0) {
      chunks.push(remaining.substring(0, maxLen));
      remaining = remaining.substring(maxLen);
    }
  }

  for (const chunk of chunks) {
    const url = `https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TG_CHAT_ID,
        text: chunk,
        parse_mode: 'HTML',
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Telegram API error: ${res.status} ${body}`);
    }
  }
}

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ─── 启动 ───
app.listen(PORT, () => {
  console.log(`🦞 OpenClaw Meet Webhook Server running on port ${PORT}`);
  console.log(`   POST /webhook/transcript — receive meeting transcripts`);
  console.log(`   GET  /health             — health check`);
  console.log(`   Telegram: ${TG_BOT_TOKEN ? '✅ configured' : '❌ not configured (set TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID)'}`);
});

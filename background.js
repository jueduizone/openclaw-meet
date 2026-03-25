// OpenClaw Meet - Background Service Worker

const STATE = {
  capturing: false,
  platform: null,
  startTime: null,
  title: null,
  transcript: [],
  tabId: null
};

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {
    case 'MEETING_STARTED':
      handleMeetingStart(msg, sender.tab);
      break;
    case 'MEETING_ENDED':
      handleMeetingEnd(msg);
      break;
    case 'CAPTION_LINE':
      if (STATE.capturing) {
        const line = msg.text.trim();
        if (line && line !== STATE.transcript[STATE.transcript.length - 1]) {
          STATE.transcript.push(line);
        }
      }
      break;
    case 'GET_STATE':
      sendResponse({ ...STATE });
      break;
    case 'TOGGLE_CAPTURE':
      if (STATE.capturing) {
        stopCapture(true);
      } else {
        startCapture(msg.platform, msg.title, msg.tabId);
      }
      sendResponse({ capturing: STATE.capturing });
      break;
  }
  return true;
});

function handleMeetingStart(msg, tab) {
  chrome.storage.sync.get(['autoCapture'], (settings) => {
    if (settings.autoCapture !== false) {
      startCapture(msg.platform, msg.title, tab.id);
    }
    // Show badge
    chrome.action.setBadgeText({ text: '●', tabId: tab.id });
    chrome.action.setBadgeBackgroundColor({ color: '#34a853', tabId: tab.id });
  });
}

function handleMeetingEnd(msg) {
  if (STATE.capturing) {
    stopCapture(true);
  }
}

function startCapture(platform, title, tabId) {
  STATE.capturing = true;
  STATE.platform = platform;
  STATE.startTime = new Date().toISOString();
  STATE.title = title || 'Untitled Meeting';
  STATE.transcript = [];
  STATE.tabId = tabId;

  if (tabId) {
    chrome.action.setBadgeText({ text: 'REC', tabId });
    chrome.action.setBadgeBackgroundColor({ color: '#ea4335', tabId });
  }

  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon48.png',
    title: 'OpenClaw Meet',
    message: `Recording started: ${STATE.title}`
  });
}

async function stopCapture(sendToWebhook = false) {
  if (!STATE.capturing) return;

  const endTime = new Date().toISOString();
  const duration = Math.round((new Date(endTime) - new Date(STATE.startTime)) / 1000);
  const transcriptText = STATE.transcript.join('\n');

  STATE.capturing = false;

  if (STATE.tabId) {
    chrome.action.setBadgeText({ text: '', tabId: STATE.tabId });
  }

  if (sendToWebhook && transcriptText.length > 0) {
    await sendTranscript({
      source: 'openclaw-meet',
      platform: STATE.platform,
      title: STATE.title,
      startTime: STATE.startTime,
      endTime,
      transcript: transcriptText,
      duration
    });
  }

  // Save to local history
  chrome.storage.local.get(['history'], (data) => {
    const history = data.history || [];
    const entry = {
      platform: STATE.platform,
      title: STATE.title,
      startTime: STATE.startTime,
      endTime,
      duration,
      lines: STATE.transcript.length,
      transcript: transcriptText  // 本地缓存完整文本
    };
    history.unshift(entry);
    // Keep last 20 meetings (transcript included)
    chrome.storage.local.set({ history: history.slice(0, 20) });
  });

  STATE.transcript = [];
  STATE.startTime = null;
  STATE.platform = null;
  STATE.title = null;
  STATE.tabId = null;
}

async function sendTranscript(payload) {
  const settings = await chrome.storage.sync.get([
    'deliveryMode', 'telegramBotToken', 'telegramChatId',
    'webhookUrl', 'webhookSecret'
  ]);

  const mode = settings.deliveryMode || 'telegram';

  if (mode === 'telegram') {
    await sendViaTelegram(payload, settings);
  } else {
    await sendViaWebhook(payload, settings);
  }
}

// ── Telegram 模式：字幕直接发到 Bot，由 OpenClaw 处理 ──
async function sendViaTelegram(payload, settings) {
  const botToken = settings.telegramBotToken;
  const chatId = settings.telegramChatId;

  if (!botToken || !chatId) {
    showNotification('Telegram not configured. Set Bot Token & Chat ID in Options.', true);
    return;
  }

  const durationMin = Math.round(payload.duration / 60);
  const lines = payload.transcript.split('\n').length;

  // 发送一条结构化消息，OpenClaw 收到后会整理纪要
  const text = [
    `🦞 *OpenClaw Meet — 会议结束*`,
    ``,
    `📋 *${escapeMarkdown(payload.title)}*`,
    `🕐 时长: ${durationMin} 分钟 | 平台: ${payload.platform} | ${lines} 行字幕`,
    ``,
    `---TRANSCRIPT---`,
    payload.transcript.substring(0, 3500), // Telegram 消息上限
    payload.transcript.length > 3500 ? '\n...(字幕过长已截断)' : ''
  ].join('\n');

  try {
    const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown'
      })
    });

    if (res.ok) {
      showNotification(`字幕已发送给 OpenClaw，正在整理纪要...`);
    } else {
      const body = await res.json();
      console.error('[OpenClaw Meet] Telegram error:', body);
      showNotification(`Telegram 发送失败: ${body.description}`, true);
    }
  } catch (err) {
    console.error('[OpenClaw Meet] Telegram error:', err);
    showNotification(`发送失败: ${err.message}`, true);
  }
}

// ── Webhook 模式（备用，用于自建服务器）──
async function sendViaWebhook(payload, settings) {
  const webhookUrl = settings.webhookUrl;

  if (!webhookUrl) {
    showNotification('No webhook URL set. Configure in Options.', true);
    return;
  }

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (settings.webhookSecret) headers['X-OpenClaw-Secret'] = settings.webhookSecret;

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    if (res.ok) {
      showNotification(`Meeting notes sent! (${payload.transcript.split('\n').length} lines)`);
    } else {
      showNotification(`Failed to send: HTTP ${res.status}`, true);
      savePending(payload);
    }
  } catch (err) {
    console.error('[OpenClaw Meet] Webhook error:', err);
    savePending(payload);
    showNotification('网络断开，已本地保存，恢复后自动重发', true);
  }
}

function savePending(payload) {
  chrome.storage.local.get(['pendingQueue'], (data) => {
    const q = data.pendingQueue || [];
    q.push({ payload, failedAt: Date.now(), retries: 0 });
    chrome.storage.local.set({ pendingQueue: q });
  });
}

async function retryPending() {
  chrome.storage.local.get(['pendingQueue'], async (data) => {
    const q = data.pendingQueue || [];
    if (q.length === 0) return;
    const settings = await chrome.storage.sync.get(['webhookUrl', 'webhookSecret']);
    if (!settings.webhookUrl) return;
    const remaining = [];
    for (const item of q) {
      if (item.retries >= 5) continue; // 超5次放弃
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (settings.webhookSecret) headers['X-OpenClaw-Secret'] = settings.webhookSecret;
        const res = await fetch(settings.webhookUrl, { method: 'POST', headers, body: JSON.stringify(item.payload) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        showNotification('之前失败的会议记录已重新发送成功 ✓');
      } catch(e) {
        item.retries = (item.retries || 0) + 1;
        remaining.push(item);
      }
    }
    chrome.storage.local.set({ pendingQueue: remaining });
  });
}

chrome.runtime.onStartup.addListener(retryPending);
setInterval(retryPending, 5 * 60 * 1000);

function escapeMarkdown(text) {
  return text.replace(/[_*[\]()~`>#+=|{}.!-]/g, '\\$&');
}

function showNotification(message, isError = false) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon48.png',
    title: 'OpenClaw Meet',
    message
  });
}

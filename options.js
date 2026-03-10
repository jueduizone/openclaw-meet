// options.js

const fields = [
  'deliveryMode', 'telegramBotToken', 'telegramChatId',
  'webhookUrl', 'webhookSecret', 'autoCapture', 'autoSend', 'notifications'
];

// 切换显示 Telegram / Webhook 配置区
document.getElementById('deliveryMode').addEventListener('change', (e) => {
  const isTelegram = e.target.value === 'telegram';
  document.getElementById('telegramSection').style.display = isTelegram ? '' : 'none';
  document.getElementById('webhookSection').style.display = isTelegram ? 'none' : '';
});

// Load saved settings
chrome.storage.sync.get(fields, (settings) => {
  const mode = settings.deliveryMode || 'telegram';
  document.getElementById('deliveryMode').value = mode;
  document.getElementById('telegramSection').style.display = mode === 'telegram' ? '' : 'none';
  document.getElementById('webhookSection').style.display = mode === 'webhook' ? '' : 'none';

  document.getElementById('telegramBotToken').value = settings.telegramBotToken || '';
  document.getElementById('telegramChatId').value = settings.telegramChatId || '';
  document.getElementById('webhookUrl').value = settings.webhookUrl || '';
  document.getElementById('webhookSecret').value = settings.webhookSecret || '';
  document.getElementById('autoCapture').checked = settings.autoCapture !== false;
  document.getElementById('autoSend').checked = settings.autoSend !== false;
  document.getElementById('notifications').checked = settings.notifications !== false;
});

// Save
document.getElementById('saveBtn').addEventListener('click', () => {
  const data = {
    deliveryMode: document.getElementById('deliveryMode').value,
    telegramBotToken: document.getElementById('telegramBotToken').value.trim(),
    telegramChatId: document.getElementById('telegramChatId').value.trim(),
    webhookUrl: document.getElementById('webhookUrl').value.trim(),
    webhookSecret: document.getElementById('webhookSecret').value.trim(),
    autoCapture: document.getElementById('autoCapture').checked,
    autoSend: document.getElementById('autoSend').checked,
    notifications: document.getElementById('notifications').checked
  };

  chrome.storage.sync.set(data, () => {
    const msg = document.getElementById('savedMsg');
    msg.style.display = 'block';
    setTimeout(() => msg.style.display = 'none', 2500);
  });
});

// Reset
document.getElementById('resetBtn').addEventListener('click', () => {
  document.getElementById('deliveryMode').value = 'telegram';
  document.getElementById('telegramBotToken').value = '';
  document.getElementById('telegramChatId').value = '';
  document.getElementById('webhookUrl').value = '';
  document.getElementById('webhookSecret').value = '';
  document.getElementById('autoCapture').checked = true;
  document.getElementById('autoSend').checked = true;
  document.getElementById('notifications').checked = true;
  document.getElementById('telegramSection').style.display = '';
  document.getElementById('webhookSection').style.display = 'none';
});

// Test webhook
document.getElementById('testWebhook').addEventListener('click', async () => {
  const url = document.getElementById('webhookUrl').value.trim();
  const resultEl = document.getElementById('testResult');

  if (!url) {
    resultEl.className = 'test-result error';
    resultEl.textContent = '❌ Please enter a webhook URL first';
    resultEl.style.display = 'block';
    return;
  }

  resultEl.className = 'test-result';
  resultEl.textContent = '⏳ Testing...';
  resultEl.style.display = 'block';

  try {
    const secret = document.getElementById('webhookSecret').value.trim();
    const headers = { 'Content-Type': 'application/json' };
    if (secret) headers['X-OpenClaw-Secret'] = secret;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        source: 'openclaw-meet',
        platform: 'test',
        title: 'Test Connection',
        startTime: new Date().toISOString(),
        endTime: new Date().toISOString(),
        transcript: 'This is a test message from OpenClaw Meet extension.',
        duration: 0
      })
    });

    if (res.ok) {
      resultEl.className = 'test-result success';
      resultEl.textContent = `✅ Connected! (HTTP ${res.status})`;
    } else {
      resultEl.className = 'test-result error';
      resultEl.textContent = `❌ Server responded with HTTP ${res.status}`;
    }
  } catch (err) {
    resultEl.className = 'test-result error';
    resultEl.textContent = `❌ Failed: ${err.message}`;
  }
});

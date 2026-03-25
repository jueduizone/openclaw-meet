// popup.js

const statusBadge = document.getElementById('statusBadge');
const statusText = document.getElementById('statusText');
const toggleBtn = document.getElementById('toggleBtn');
const meetingInfo = document.getElementById('meetingInfo');
const meetingTitle = document.getElementById('meetingTitle');
const meetingMeta = document.getElementById('meetingMeta');
const transcriptCount = document.getElementById('transcriptCount');
const historyList = document.getElementById('historyList');

function formatDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function platformLabel(platform) {
  const map = { 'google-meet': 'Meet', 'zoom': 'Zoom', 'teams': 'Teams' };
  return map[platform] || platform;
}

function updateUI(state) {
  const { capturing, platform, startTime, title, transcript } = state;

  if (capturing) {
    statusBadge.className = 'status-badge recording';
    statusText.textContent = 'Recording';
    toggleBtn.className = 'btn btn-danger';
    toggleBtn.textContent = '⏹ Stop & Send to OpenClaw';
    toggleBtn.disabled = false;
    meetingInfo.style.display = 'block';
    meetingTitle.textContent = title || 'Untitled Meeting';
    meetingMeta.textContent = `${platformLabel(platform)} · Started ${formatTime(startTime)}`;
    const lines = Array.isArray(transcript) ? transcript.length : 0;
    transcriptCount.textContent = `${lines} caption line${lines !== 1 ? 's' : ''} captured`;
  } else if (platform) {
    statusBadge.className = 'status-badge in-meeting';
    statusText.textContent = 'In Meeting';
    toggleBtn.className = 'btn btn-primary';
    toggleBtn.textContent = '▶ Start Capture';
    toggleBtn.disabled = false;
    meetingInfo.style.display = 'block';
    meetingTitle.textContent = title || 'Untitled Meeting';
    meetingMeta.textContent = platformLabel(platform);
    transcriptCount.textContent = 'Not recording';
  } else {
    statusBadge.className = 'status-badge idle';
    statusText.textContent = 'Idle';
    toggleBtn.className = 'btn btn-disabled';
    toggleBtn.textContent = 'Not in a meeting';
    toggleBtn.disabled = true;
    meetingInfo.style.display = 'none';
    transcriptCount.textContent = '—';
  }
}

function loadHistory() {
  chrome.storage.local.get(['history'], (data) => {
    const history = data.history || [];
    if (history.length === 0) {
      historyList.innerHTML = '<div class="no-history">No meetings yet</div>';
      return;
    }
    historyList.innerHTML = history.slice(0, 5).map((item, idx) => `
      <div class="history-item">
        <div class="title">
          <span class="platform-tag">${platformLabel(item.platform)}</span>
          ${item.title || 'Untitled'}
        </div>
        <div class="meta">${formatTime(item.startTime)} · ${formatDuration(item.duration || 0)} · ${item.lines || 0} lines</div>
        ${item.transcript ? `<div style="margin-top:4px"><a href="#" style="font-size:10px;color:#E53E3E;text-decoration:none;" onclick="copyTranscript(${idx});return false;">📋 复制原文</a></div>` : ''}
      </div>
    `).join('');
  });
}

// Get current state
chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
  if (state) updateUI(state);
});

// Toggle button
toggleBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TOGGLE_CAPTURE' }, (response) => {
    if (response) {
      // Re-fetch state
      chrome.runtime.sendMessage({ type: 'GET_STATE' }, updateUI);
    }
  });
});

// Options link
document.getElementById('optionsLink').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// Load history
loadHistory();

// Refresh state every 2s while popup is open
setInterval(() => {
  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
    if (state) updateUI(state);
  });
}, 2000);

// Copy transcript from history
function fallbackCopy(text) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.focus()
  ta.select()
  try {
    document.execCommand('copy')
    alert('已复制到剪贴板（' + text.split('\n').length + ' 行）')
  } catch(e) {
    alert('复制失败，请手动复制')
  }
  document.body.removeChild(ta)
}

window.copyTranscript = function(idx) {
  chrome.storage.local.get(['history'], (data) => {
    const item = (data.history || [])[idx]
    if (!item || !item.transcript) return
    const text = item.transcript
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => alert('已复制 ' + text.split('\n').length + ' 行字幕到剪贴板'))
        .catch(() => fallbackCopy(text))
    } else {
      fallbackCopy(text)
    }
  })
}

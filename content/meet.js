// Google Meet Content Script
// Captures live captions via DOM observation

(function () {
  if (window.__openclawMeetInjected) return;
  window.__openclawMeetInjected = true;

  const PLATFORM = 'google-meet';
  let observer = null;
  let meetingActive = false;
  let captionRetryTimer = null;

  // Google Meet 字幕选择器 —— 按优先级排列，覆盖 2024-2026 已知 DOM 结构变化
  const CAPTION_SELECTORS = [
    // 2025-2026: 新版 Meet 字幕容器
    '[jsname="dsyhDe"]',                          // 字幕最外层容器
    '[jsname="tgaKEf"]',                          // 说话者名字 + 文字
    '[jsname="YSxPC"]',                           // 字幕文本行

    // 基于 data 属性
    '[data-message-text]',                        // 字幕文本（稳定属性）
    '[data-self-name]',                           // 说话者标记

    // 基于 aria 标签（辅助功能属性，相对稳定）
    '[aria-label*="caption"]',
    '[aria-label*="Caption"]',
    '[aria-label*="字幕"]',
    '[aria-live="polite"][role="region"]',         // 无障碍 live region 常用于字幕
    '[aria-live="assertive"]',

    // 基于 class 名（会变，但作为 fallback）
    '.a4cQT',                                     // 老版字幕容器
    '.TBMuR',                                     // 老版字幕文本
    '.iOzk7',                                     // 2024 字幕区域
    '.bh44bd',                                    // 字幕滚动区
    '.Mz6pEf',                                    // 字幕面板

    // 通配 fallback
    'div[class*="caption"]',
    'div[class*="Caption"]',
    'div[class*="subtitle"]',
    'div[class*="Subtitle"]',
    'div[class*="closed-caption"]',

    // 底部字幕条（非面板模式）
    '.bZWOuc',                                    // 底部字幕
    'div[jscontroller][jsname] div[jsname] span'  // 超宽泛 fallback
  ];

  // 会议状态检测选择器
  const MEETING_ACTIVE_SELECTORS = [
    '[data-call-ended="false"]',
    '[jsname="BOHaEe"]',                          // 会议主区域
    '.crqnQb',                                    // 通话界面
    '[data-meeting-code]',                        // 会议代码
    '[data-unresolved-meeting-id]',
    '.VfPpkd-Bz112c-LgbsSe[aria-label*="camera"]', // 摄像头按钮（说明在通话中）
    '[jsname="CQylAd"]',                          // 挂断按钮
    'button[aria-label*="Leave"]',
    'button[aria-label*="离开"]',
    'button[aria-label*="退出"]'
  ];

  function findCaptionContainer() {
    for (const sel of CAPTION_SELECTORS) {
      try {
        const el = document.querySelector(sel);
        if (el && el.textContent.trim().length > 0) return el;
      } catch (e) { /* 忽略无效选择器 */ }
    }
    // 最终 fallback：扫描含有多个 span 子元素的 div（字幕通常是多行 span）
    const candidates = document.querySelectorAll('div[jsname]');
    for (const div of candidates) {
      const spans = div.querySelectorAll('span');
      if (spans.length >= 2 && div.offsetHeight > 0 && div.offsetHeight < 200) {
        const text = div.textContent.trim();
        if (text.length > 5 && text.length < 500) return div;
      }
    }
    return null;
  }

  function getMeetingTitle() {
    const selectors = [
      '[data-meeting-title]',
      '[data-unresolved-meeting-id]',
      '.u6vdEc',
      '.r4nke',
      'h1'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        return el.textContent.trim();
      }
    }
    return document.title.replace(' - Google Meet', '').replace(' | Google Meet', '').trim();
  }

  function isMeetingPage() {
    return /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(window.location.href);
  }

  function isMeetingActive() {
    for (const sel of MEETING_ACTIVE_SELECTORS) {
      try {
        if (document.querySelector(sel)) return true;
      } catch (e) { /* ignore */ }
    }
    return false;
  }

  function startObservingCaptions() {
    if (observer) return;

    const container = findCaptionContainer();
    if (container) {
      observeContainer(container);
      return;
    }

    // 字幕容器还没出现，持续监听 DOM 变化等它出现
    const bodyObserver = new MutationObserver(() => {
      const c = findCaptionContainer();
      if (c) {
        bodyObserver.disconnect();
        observeContainer(c);
      }
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });

    // 同时每 3 秒轮询一次作为 fallback（MutationObserver 可能漏掉 shadow DOM 内变化）
    if (captionRetryTimer) clearInterval(captionRetryTimer);
    captionRetryTimer = setInterval(() => {
      if (observer) {
        clearInterval(captionRetryTimer);
        captionRetryTimer = null;
        return;
      }
      const c = findCaptionContainer();
      if (c) {
        bodyObserver.disconnect();
        clearInterval(captionRetryTimer);
        captionRetryTimer = null;
        observeContainer(c);
      }
    }, 3000);
  }

  function observeContainer(container) {
    const seen = new Set();
    let lastFullText = '';

    observer = new MutationObserver(() => {
      const fullText = container.textContent.trim();
      if (fullText === lastFullText) return;
      lastFullText = fullText;

      const lines = fullText.split('\n').map(l => l.trim()).filter(l => l.length > 2);
      for (const line of lines) {
        if (!seen.has(line)) {
          seen.add(line);
          chrome.runtime.sendMessage({ type: 'CAPTION_LINE', text: line, platform: PLATFORM });
        }
      }

      // 防 seen 集合无限增长
      if (seen.size > 5000) {
        const arr = [...seen];
        arr.splice(0, arr.length - 2000);
        seen.clear();
        arr.forEach(s => seen.add(s));
      }
    });

    observer.observe(container, { childList: true, subtree: true, characterData: true });
    console.log('[OpenClaw Meet] Caption observer attached to:', container.tagName, container.className);
  }

  function checkMeetingState() {
    const inMeeting = isMeetingPage() && isMeetingActive();

    if (inMeeting && !meetingActive) {
      meetingActive = true;
      chrome.runtime.sendMessage({
        type: 'MEETING_STARTED',
        platform: PLATFORM,
        title: getMeetingTitle()
      });
      startObservingCaptions();
    } else if (!inMeeting && meetingActive) {
      meetingActive = false;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (captionRetryTimer) {
        clearInterval(captionRetryTimer);
        captionRetryTimer = null;
      }
      chrome.runtime.sendMessage({ type: 'MEETING_ENDED', platform: PLATFORM });
    }
  }

  // 定期检测会议状态
  setInterval(checkMeetingState, 2000);
  checkMeetingState();

  // SPA 路由变化监听
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(checkMeetingState, 1000);
    }
  }).observe(document.body, { childList: true, subtree: true });
})();

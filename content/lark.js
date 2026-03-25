// Feishu / Lark Meet Content Script
// 目标域名：vc.feishu.cn（国内）/ vc.larksuite.com（海外）
//
// 飞书视频会议字幕 DOM 结构（2024-2025 观察）：
// div[class*="subtitle"]                     ← 字幕总容器（class 含 subtitle）
//   div[class*="subtitle-item"]              ← 每条字幕行
//     span[class*="name"]                    ← 发言人姓名
//     span[class*="content"]                 ← 字幕文本（characterData 在此变化）
//
// 备用结构（旧版 / 企业定制版）：
// [data-testid="subtitle-container"]
//   [data-testid="subtitle-item"]
//     [data-testid="subtitle-speaker"]
//     [data-testid="subtitle-text"]

(function () {
  if (window.__openclawLarkInjected) return;
  window.__openclawLarkInjected = true;

  const PLATFORM = 'lark';
  let transcriptObserver = null;
  let meetingActive = false;

  let personNameBuffer = '';
  let transcriptTextBuffer = '';

  // ─── 选择器 fallback 数组 ────────────────────────────────────────────────────

  // 字幕根容器候选（按稳定性降序）
  const CAPTION_ROOT_SELECTORS = [
    '[class*="subtitle-panel"]',         // 飞书标准字幕面板
    '[class*="SubtitlePanel"]',          // 驼峰命名变体
    '[data-testid="subtitle-container"]', // testid 变体（飞书内部测试 id）
    '[class*="caption-container"]',      // 通用兜底
  ];

  // 发言人姓名选择器
  const SPEAKER_NAME_SELECTORS = [
    '[class*="subtitle-name"]',
    '[class*="SubtitleName"]',
    '[data-testid="subtitle-speaker"]',
    '[class*="speaker-name"]',
  ];

  // 字幕文本选择器
  const CAPTION_TEXT_SELECTORS = [
    '[class*="subtitle-content"]',
    '[class*="SubtitleContent"]',
    '[data-testid="subtitle-text"]',
    '[class*="caption-text"]',
  ];

  // ─── 工具函数 ────────────────────────────────────────────────────────────────

  function getMeetingTitle() {
    // 飞书会议标题常见位置
    const candidates = [
      document.querySelector('[class*="meeting-title"]'),
      document.querySelector('[class*="MeetingTitle"]'),
      document.querySelector('[data-testid="meeting-title"]'),
    ];
    const el = candidates.find(Boolean);
    return el ? el.textContent.trim() : document.title.replace(/\s*[-|]\s*飞书.*$/i, '').trim();
  }

  function isMeetingPage() {
    return /vc\.(feishu\.cn|larksuite\.com)\/j\//.test(window.location.href);
  }

  function findCaptionRoot() {
    for (const sel of CAPTION_ROOT_SELECTORS) {
      const el = document.querySelector(sel);
      if (el) return Promise.resolve({ el, selector: sel });
    }
    return new Promise((resolve) => {
      const check = () => {
        for (const sel of CAPTION_ROOT_SELECTORS) {
          const el = document.querySelector(sel);
          if (el) return resolve({ el, selector: sel });
        }
        requestAnimationFrame(check);
      };
      check();
    });
  }

  function getSpeakerName(subtitleItem) {
    for (const sel of SPEAKER_NAME_SELECTORS) {
      const el = subtitleItem?.querySelector(sel);
      if (el?.textContent?.trim()) return el.textContent.trim();
    }
    return '未知';
  }

  function getCaptionText(subtitleItem) {
    for (const sel of CAPTION_TEXT_SELECTORS) {
      const el = subtitleItem?.querySelector(sel);
      if (el?.textContent?.trim()) return el.textContent.trim();
    }
    // 没有命中专用选择器时，尝试直接取 characterData 父节点文本
    return null;
  }

  // ─── 捕获逻辑 ────────────────────────────────────────────────────────────────

  function startCapturing() {
    if (transcriptObserver) return;

    findCaptionRoot().then(({ el: captionRoot, selector }) => {
      console.log(`[OpenClaw Lark] Caption root found via "${selector}", attaching observer`);

      transcriptObserver = new MutationObserver((mutationsList) => {
        mutationsList.forEach((mutation) => {
          // 处理文本节点直接修改（characterData）
          if (mutation.type === 'characterData') {
            const textNode = mutation.target;
            // 向上找字幕行容器
            let subtitleItem = textNode.parentElement;
            while (subtitleItem && !SPEAKER_NAME_SELECTORS.some(sel => subtitleItem.matches?.(sel.replace(/^\[/, '').replace(/\]$/, '')))) {
              // 向上最多 5 层找含 speaker 信息的父元素
              subtitleItem = subtitleItem.parentElement;
              if (!subtitleItem || subtitleItem === captionRoot) break;
            }

            const currentText = textNode.textContent?.trim();
            if (!currentText || currentText.length < 2) return;

            // 尝试从字幕行找发言人
            const rowEl = textNode.parentElement?.closest('[class*="subtitle-item"], [class*="SubtitleItem"], [data-testid="subtitle-item"]') || textNode.parentElement?.parentElement;
            const currentPerson = getSpeakerName(rowEl) || getSpeakerName(textNode.parentElement?.parentElement);

            flushOrBuffer(currentPerson, currentText);
            return;
          }

          // 处理新增字幕行（childList）
          if (mutation.type === 'childList') {
            mutation.addedNodes.forEach((node) => {
              if (node.nodeType !== 1) return; // 只处理 element 节点
              const textContent = getCaptionText(node);
              if (!textContent || textContent.length < 2) return;
              const currentPerson = getSpeakerName(node);
              flushOrBuffer(currentPerson, textContent);
            });
          }
        });
      });

      transcriptObserver.observe(captionRoot, {
        childList: true,
        subtree: true,
        characterData: true
      });
    });
  }

  function flushOrBuffer(currentPerson, currentText) {
    if (personNameBuffer && personNameBuffer !== currentPerson) {
      if (transcriptTextBuffer) {
        chrome.runtime.sendMessage({
          type: 'CAPTION_LINE',
          text: `${personNameBuffer}: ${transcriptTextBuffer}`,
          platform: PLATFORM
        });
      }
      personNameBuffer = currentPerson;
      transcriptTextBuffer = currentText;
    } else if (!personNameBuffer) {
      personNameBuffer = currentPerson;
      transcriptTextBuffer = currentText;
    } else {
      transcriptTextBuffer = currentText;
    }
  }

  function stopCapturing() {
    if (personNameBuffer && transcriptTextBuffer) {
      chrome.runtime.sendMessage({
        type: 'CAPTION_LINE',
        text: `${personNameBuffer}: ${transcriptTextBuffer}`,
        platform: PLATFORM
      });
    }
    personNameBuffer = '';
    transcriptTextBuffer = '';

    if (transcriptObserver) {
      transcriptObserver.disconnect();
      transcriptObserver = null;
    }
  }

  // ─── 会议状态检测 ─────────────────────────────────────────────────────────────

  function checkMeetingState() {
    // 飞书会议进行中的判断：URL 含会议 ID + 存在离开/挂断按钮
    const hasLeaveBtn = !!(
      document.querySelector('[class*="leave-btn"]') ||
      document.querySelector('[class*="LeaveBtn"]') ||
      document.querySelector('[data-testid="leave-meeting"]') ||
      document.querySelector('[aria-label*="离开"]') ||
      document.querySelector('[aria-label*="Leave"]')
    );

    const inMeeting = isMeetingPage() && hasLeaveBtn;

    if (inMeeting && !meetingActive) {
      meetingActive = true;
      chrome.runtime.sendMessage({
        type: 'MEETING_STARTED',
        platform: PLATFORM,
        title: getMeetingTitle()
      });
      startCapturing();
    } else if (!inMeeting && meetingActive) {
      meetingActive = false;
      stopCapturing();
      chrome.runtime.sendMessage({ type: 'MEETING_ENDED', platform: PLATFORM });
    }
  }

  setInterval(checkMeetingState, 2000);
  checkMeetingState();

  // SPA 路由变化
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(checkMeetingState, 1000);
    }
  }).observe(document.body, { childList: true, subtree: true });
})();

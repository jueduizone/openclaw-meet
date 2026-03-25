// Google Meet Content Script — 参考 Transcriptonic 的 DOM 结构（2024-2026）
// https://github.com/vivek-nexus/transcriptonic

(function () {
  if (window.__openclawMeetInjected) return;
  window.__openclawMeetInjected = true;

  const PLATFORM = 'google-meet';
  let transcriptObserver = null;
  let meetingActive = false;

  // Google Meet DOM 结构（2026 实测）：
  // div[role="region"][tabindex="0"]   ← 字幕根容器
  //   div[jsname="dsyhDe"]            ← 字幕面板
  //     div.nMcdL                     ← 每个发言人的块
  //       div.KcIKyf.jxFHg
  //         span.NWpY1d              ← 发言人名字
  //       div.ygicle.VbkSUe          ← 字幕文本（实测 2026）
  //
  // 备用文字选择器（旧版）: [jsname="tgaKEf"]

  // 按人名分块缓冲，避免重复捕获
  let personNameBuffer = '';
  let transcriptTextBuffer = '';

  function getMeetingTitle() {
    const el = document.querySelector('.u6vdEc');
    return el ? el.innerText.trim() : document.title.replace(/ [-|] Google Meet$/i, '').trim();
  }

  function isMeetingPage() {
    return /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(window.location.href);
  }

  // 等待某个选择器出现（requestAnimationFrame 轮询，低 CPU 占用）
  function waitForElement(selector, text) {
    return new Promise((resolve) => {
      const check = () => {
        if (text) {
          const el = Array.from(document.querySelectorAll(selector)).find(e => e.textContent === text);
          if (el) return resolve(el);
        } else {
          const el = document.querySelector(selector);
          if (el) return resolve(el);
        }
        requestAnimationFrame(check);
      };
      check();
    });
  }

  // 字幕根容器候选选择器（按稳定性降序）
  // 1. role=region + tabindex: 目前最稳定
  // 2. jsname="dsyhDe": 字幕面板本身
  // 3. .Gv1mTb-ij8cu-haAclf: 2025 新版会议界面字幕区
  // 4. .a4cQT: 旧版 Meet 字幕根（2023 年前）
  const CAPTION_ROOT_SELECTORS = [
    'div[role="region"][tabindex="0"]',
    'div[jsname="dsyhDe"]',
    '.Gv1mTb-ij8cu-haAclf',
    '.a4cQT',
  ];

  // 发言人姓名选择器 fallback
  const SPEAKER_NAME_SELECTORS = [
    '.NWpY1d',            // 2026 实测
    '.KcIKyf',
    '[jsname="bVHRYd"]',
    '.zs7s8d',
  ];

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

  function getSpeakerName(speakerBlock) {
    for (const sel of SPEAKER_NAME_SELECTORS) {
      const el = speakerBlock?.querySelector(sel);
      if (el?.textContent?.trim()) return el.textContent.trim();
    }
    return '未知';
  }

  function startCapturing() {
    if (transcriptObserver) return;

    findCaptionRoot().then(({ el: transcriptRoot, selector }) => {
      console.log(`[OpenClaw Meet] Caption root found via "${selector}", attaching observer`);

      transcriptObserver = new MutationObserver((mutationsList) => {
        // 遍历所有 .nMcdL 块，提取最新字幕
        const blocks = document.querySelectorAll('.nMcdL');
        blocks.forEach((block) => {
          // 字幕文字（2026: .ygicle/.VbkSUe；旧版: [jsname="tgaKEf"]）
          const textEl = block.querySelector('.ygicle, .VbkSUe, [jsname="tgaKEf"]');
          const currentText = textEl?.textContent?.trim();
          if (!currentText || currentText.length < 2) return;

          // 发言人（2026: .NWpY1d；旧版: .KcIKyf）
          const currentPerson = getSpeakerName(block) || '未知';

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
        });
      });

      transcriptObserver.observe(transcriptRoot, {
        childList: true,
        subtree: true,
        characterData: true
      });
    });
  }

  function stopCapturing() {
    // Flush 剩余 buffer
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

  function checkMeetingState() {
    // 用挂断按钮（.google-symbols, text=call_end）判断是否在会议中，与 Transcriptonic 一致
    const inMeeting = isMeetingPage() && !!Array.from(
      document.querySelectorAll('.google-symbols')
    ).find(el => el.textContent === 'call_end');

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

  // 每 2 秒检测会议状态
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

// Google Meet Content Script — 参考 Transcriptonic 的 DOM 结构（2024-2026）
// https://github.com/vivek-nexus/transcriptonic

(function () {
  if (window.__openclawMeetInjected) return;
  window.__openclawMeetInjected = true;

  const PLATFORM = 'google-meet';
  let transcriptObserver = null;
  let meetingActive = false;

  // 当前 Google Meet DOM 结构（2024-2026）：
  // div[role="region"][tabindex="0"]          ← 字幕根容器（最稳定）
  //   div jsname="dsyhDe"                     ← 字幕面板
  //     div.nMcdL                             ← 每个发言人的块
  //       div.KcIKyf                          ← 发言人姓名
  //       div jsname="tgaKEf"                 ← 字幕文本（characterData 在这里变化）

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

  function startCapturing() {
    if (transcriptObserver) return;

    // 等字幕容器出现（无论字幕是否已开启，这个元素一直存在）
    waitForElement('div[role="region"][tabindex="0"]').then((transcriptRoot) => {
      console.log('[OpenClaw Meet] Caption root found, attaching observer');

      transcriptObserver = new MutationObserver((mutationsList) => {
        mutationsList.forEach((mutation) => {
          if (mutation.type !== 'characterData') return;

          // 向上找到发言人块
          const textEl = mutation.target.parentElement;
          const speakerBlock = textEl?.parentElement?.parentElement;

          // 找发言人姓名：.KcIKyf（兼容老版 .KcIKyf jxFHg）
          const personNameEl = speakerBlock?.querySelector('.KcIKyf, [jsname="dsyhDe"] .KcIKyf');
          // 找字幕文本：jsname="tgaKEf"
          const currentText = textEl?.textContent?.trim();
          const currentPerson = personNameEl?.textContent?.trim() || '未知';

          if (!currentText || currentText.length < 2) return;

          // 新人开始发言 → 先 flush 上一段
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
            // 同一人继续说，更新 buffer（Meet 会实时修改同一行）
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

// Microsoft Teams Content Script

(function () {
  if (window.__openclawTeamsInjected) return;
  window.__openclawTeamsInjected = true;

  const PLATFORM = 'teams';
  let observer = null;
  let meetingActive = false;

  const CAPTION_SELECTORS = [
    '[data-tid="captions-renderer"]',
    '.ui-chat__item__message',
    '[class*="caption"]',
    '[class*="transcript-item"]'
  ];

  function getMeetingTitle() {
    const el = document.querySelector('[data-tid="call-title"], .ts-calling-thread-header__title');
    return el ? el.textContent.trim() : 'Teams Meeting';
  }

  function isInMeeting() {
    return !!document.querySelector('[data-tid="callingStatusBar"], .calling-unified-bar-container, [class*="calling-screen"]');
  }

  function startObservingCaptions() {
    if (observer) return;

    const seen = new Set();
    observer = new MutationObserver(() => {
      for (const sel of CAPTION_SELECTORS) {
        document.querySelectorAll(sel).forEach(el => {
          const text = el.textContent.trim();
          if (text && text.length > 2 && !seen.has(text)) {
            seen.add(text);
            chrome.runtime.sendMessage({ type: 'CAPTION_LINE', text, platform: PLATFORM });
          }
        });
      }
    });

    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function checkMeetingState() {
    const inMeeting = isInMeeting();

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
      if (observer) { observer.disconnect(); observer = null; }
      chrome.runtime.sendMessage({ type: 'MEETING_ENDED', platform: PLATFORM });
    }
  }

  setInterval(checkMeetingState, 2000);
  checkMeetingState();
})();

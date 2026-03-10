// Zoom Web Client Content Script

(function () {
  if (window.__openclawZoomInjected) return;
  window.__openclawZoomInjected = true;

  const PLATFORM = 'zoom';
  let observer = null;
  let meetingActive = false;

  const CAPTION_SELECTORS = [
    '.caption-line',
    '.live-transcription__sentence',
    '[class*="caption"]',
    '[class*="transcript"]'
  ];

  function getMeetingTitle() {
    const el = document.querySelector('.meeting-topic, [class*="meeting-topic"], .meeting-info__topic');
    return el ? el.textContent.trim() : 'Zoom Meeting';
  }

  function isInMeeting() {
    return !!document.querySelector('.meeting-app, [class*="meeting-client"], #wc-container-left');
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

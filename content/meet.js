// Google Meet Content Script
// Captures live captions via DOM observation

(function () {
  if (window.__openclawMeetInjected) return;
  window.__openclawMeetInjected = true;

  const PLATFORM = 'google-meet';
  let observer = null;
  let meetingActive = false;

  // Caption selectors (Google Meet uses dynamic class names; try multiple)
  const CAPTION_SELECTORS = [
    '[jsname="tgaKEf"]',      // Speaker name + text container
    '.a4cQT',                  // Caption container
    '[data-message-text]',     // Alternative
    '.TBMuR',                  // Caption text
    'div[class*="caption"]'   // Generic fallback
  ];

  function findCaptionContainer() {
    for (const sel of CAPTION_SELECTORS) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function getMeetingTitle() {
    // Try to get meeting name from page
    const titleEl = document.querySelector('[data-meeting-title], .u6vdEc, .r4nke, h1');
    return titleEl ? titleEl.textContent.trim() : document.title.replace(' - Google Meet', '').trim();
  }

  function isMeetingPage() {
    return /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(window.location.pathname);
  }

  function startObservingCaptions() {
    if (observer) return;

    // Wait for caption container to appear
    const bodyObserver = new MutationObserver(() => {
      const container = findCaptionContainer();
      if (container) {
        bodyObserver.disconnect();
        observeContainer(container);
      }
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });
  }

  function observeContainer(container) {
    const seen = new Set();

    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        // Collect all text nodes added
        const texts = [];
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === Node.TEXT_NODE) {
            texts.push(node.textContent);
          } else if (node.nodeType === Node.ELEMENT_NODE) {
            texts.push(node.textContent);
          }
        });

        for (const text of texts) {
          const line = text.trim();
          if (line && line.length > 2 && !seen.has(line)) {
            seen.add(line);
            chrome.runtime.sendMessage({ type: 'CAPTION_LINE', text: line, platform: PLATFORM });
          }
        }
      }

      // Also scan full container text periodically for any missed lines
      const fullText = container.textContent.trim();
      if (fullText && !seen.has(fullText)) {
        const lines = fullText.split('\n').map(l => l.trim()).filter(l => l.length > 2);
        lines.forEach(line => {
          if (!seen.has(line)) {
            seen.add(line);
            chrome.runtime.sendMessage({ type: 'CAPTION_LINE', text: line, platform: PLATFORM });
          }
        });
      }
    });

    observer.observe(container, { childList: true, subtree: true, characterData: true });
  }

  function checkMeetingState() {
    const inMeeting = isMeetingPage() && !!document.querySelector('[data-call-ended="false"], .crqnQb, [jsname="BOHaEe"]');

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
      chrome.runtime.sendMessage({ type: 'MEETING_ENDED', platform: PLATFORM });
    }
  }

  // Poll for meeting state changes
  setInterval(checkMeetingState, 2000);
  checkMeetingState();

  // Also watch for URL changes (SPA navigation)
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(checkMeetingState, 1000);
    }
  }).observe(document.body, { childList: true, subtree: true });
})();

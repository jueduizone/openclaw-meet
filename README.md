# OpenClaw Meet 🦞

A Chrome Extension (Manifest V3) that captures meeting transcripts and sends them to **OpenClaw** for AI-powered meeting minutes.

## Features

- 🎯 **Multi-platform**: Google Meet, Zoom (web), Microsoft Teams
- 🤖 **Auto-detect**: Automatically detects when you join a meeting
- 📝 **Caption capture**: Hooks into live captions/subtitles via DOM observation
- 🚀 **Auto-send**: Sends transcript to OpenClaw webhook when meeting ends
- 📊 **Meeting history**: Keeps track of recent meetings

## Installation (Developer Mode)

1. Open Chrome → `chrome://extensions/`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select this folder (`openclaw-meet/`)

## Setup

1. Click the 🦞 icon in Chrome toolbar
2. Click **Settings** (or right-click → Options)
3. Enter your **OpenClaw webhook URL**
4. Save settings

## OpenClaw Webhook

The extension POSTs transcripts to your webhook URL with this payload:

```json
{
  "source": "openclaw-meet",
  "platform": "google-meet",
  "title": "Meeting Title",
  "startTime": "2026-03-11T08:00:00.000Z",
  "endTime": "2026-03-11T09:00:00.000Z",
  "transcript": "Full transcript text...",
  "duration": 3600
}
```

## Supported Platforms

| Platform | URL Pattern | Status |
|----------|-------------|--------|
| Google Meet | meet.google.com | ✅ Stable |
| Zoom | zoom.us/wc/, zoom.us/j/ | ✅ Beta |
| Teams | teams.microsoft.com | ✅ Beta |

## Notes

- **Captions must be enabled** in the meeting for capture to work
- Google Meet: Click CC button to enable captions
- Zoom: Enable live transcript in meeting controls
- Teams: Turn on Live Captions

## TODO

- [ ] Add webhook endpoint handler to OpenClaw skill
- [ ] Support for Lark/Feishu meetings
- [ ] Manual transcript editor before sending
- [ ] Export to Google Docs / Notion

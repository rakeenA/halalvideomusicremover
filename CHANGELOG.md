# Changelog

Versions follow [semantic versioning](https://semver.org). Dates are the day the version was finished.

## 3.0.3 (27 December 2026)

The first public release of the extension.

**Fixed**
- Starting it in a second tab, or double-clicking there, never brings the first tab's music back.
- A crash of the whole extension leaves the tab muted instead of letting its music play.
- A muted tab stays muted if it then can't be cleaned, and says why.
- A second player on the page is heard while the first is paused.
- Sound that stops after sleep, or when headphones are changed, is started again.
- The sign comes back when a site removes it, and no style of the page can hide it.
- A locked video no longer blocks the next one. A video sent to another screen is paused where the site allows it.
- Volume, captions and picture stay right through pauses, changes of mode and slower headphones.

**Changed**
- New name and look: Live Music Remover, formerly Halal Music Remover.
- "Allow" asks for one site at a time, and only for web addresses.
- The timing tone gets a second try if it wasn't heard.

**Known faults**
- When a site mutes its own video for a moment, up to three seconds of speech are lost in the cleanest mode.
- When the extension is updated or switched off during a video, the next video plays with its music.

## 3.0.2 (26 December 2026, not released)

- Asks before it captures anything. Until you agree, a click only opens the page that explains.
- Quick mode on a computer that can't keep up: short gaps instead of long silence.
- The sign says when sound is missing, and after a while asks whether to wait or stop.
- After a busy start, both models are timed again instead of staying in quick mode for good.
- "No wait" mode is taken out until it is proven with the real model. The code is in the history, up to commit `9a7862e`.

## 3.0.1 (26 December 2026, not released)

- Clicking before the page has loaded says to click again, not that the page can't be cleaned.

## 3.0.0 (25 December 2026, not released)

- A new program: a Chrome extension that cleans the sound of a tab while it plays.

## 2.0 (25 December 2026, not released)

- A rewrite of the Python program that cleans video files on your computer, on the `rebuild-v2` branch.

## 1.0.0 (2 November 2025)

- A Python program that downloads a video and removes its music with Demucs, on the `v1-python` branch.

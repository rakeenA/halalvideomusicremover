# Halal Music Remover

**Watch any video without its music. The voices stay, on almost any website, and nothing leaves your computer.**

Click the button while a video plays. The music goes, the voices carry on, and the picture stays in step with them. No account, no upload, no links to paste.

- **Any site you can open in Chrome.** Not only YouTube: it works on the sound of the tab, whatever the website.
- **Clear voices.** A real voice-separation model runs on your computer, and a second small one tidies up after it. See [the numbers](#how-good-is-it).
- **When something goes wrong, it goes quiet.** If the engine breaks or your computer can't keep up, you hear silence, not the original. If cleaning ends without you asking for it, the tab is paused and muted.
- **Private.** The models are part of the extension. It never contacts a server, and nothing you watch is saved or sent. It only remembers your settings: Automatic or Always quick, and the sites where you chose "No wait".

**Everything that isn't a voice goes too.** Footsteps, rain, crowds and engines are removed or turned well down along with the music. Singing is a voice, so it stays: the extension takes out instruments, it doesn't judge songs.

## Install

It isn't in the Chrome Web Store yet, so it takes a few more clicks. You need Chrome, Edge, Brave or another Chromium browser, version 116 or newer, on a computer.

1. Download the newest **halal-music-remover** zip from [Releases](https://github.com/rakeenA/halalvideomusicremover/releases) and unzip it somewhere it can stay.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Choose **Load unpacked** and pick the unzipped `halal-music-remover` folder.
4. Click the puzzle piece next to the address bar, and pin **Halal Music Remover**.

## Use

Open a video and click the button, or press **Alt+Shift+M**. Click again to turn it off.

A small sign on the video says what is happening. The extension picks the best of three ways of working:

| | Cleanest | Cleanest, no wait | Quick |
| --- | --- | --- | --- |
| Voices | Clearest | Clearest | A little less clear |
| Wait | Picture and sound run 2 to 4 seconds late, together | None | Almost none |
| Used for | Lectures, news, documentaries, films | The same, on streaming sites you allow | Shorts and reels, players inside other pages, slow computers |

- **Cleanest** takes those few seconds again at every start and jump, and when you come back to the tab. The site's progress bar runs that far ahead of the picture. Captions wait with the picture on YouTube and other common players.
- **No wait** is new and still being tried out. Open **More** on the sign and choose **No wait on this site**. Many players load their sound ahead of time, so it can be cleaned before you get there.
- **Quick** can always be chosen: **More**, then **Always quick**.

## How good is it?

Fourteen 30-second clips, eight in English and six in South Asian languages, with music and sound effects, against [NoMusic](https://github.com/mohamedsadiqaguenaou/NoMusic), the best free extension we know that also works on any site. Typical result, worst clip in brackets.

| | Music left, speech over music | Voice clarity | Music left, film scenes | Voice clarity |
| --- | --- | --- | --- | --- |
| NoMusic 3.1.1 | -22.7 dB (-16.3) | 0.82 (0.63) | -26.9 dB (-17.3) | 0.53 (0.20) |
| **Cleanest** | **-26.8 dB (-20.1)** | **0.92 (0.83)** | **-27.5 dB (-20.6)** | **0.66 (0.43)** |
| Quick | -21.1 dB (-16.0) | 0.84 (0.69) | | |
| Quick, light model for very slow computers | -17.4 dB (-12.0) | 0.75 (0.63) | | |

Music left: -20 dB means a hundredth of its energy remains. Voice clarity (ESTOI) runs from 0 to 1.

Cleanest keeps voices much clearer. Quick is about level with NoMusic. On a very slow or busy computer Quick falls back to a lighter model, and there NoMusic does better. These are files. Three clips recorded live in Chrome with the cleanest mode, on a laptop with an Intel i5-13420H, matched their file scores to within 0.6 dB, with no gaps and 3.1 seconds of delay. For Cleanest, the big model ran in Python, the way the extension runs it but hearing 0.3 seconds ahead instead of 0.2; the last steps, and all of Quick, are the extension's own code. Several clips share the same music, so this is fewer than fourteen different pieces.

## What it can't do

- **Locked videos.** Netflix, Disney+ and other sites that lock their videos (DRM) aren't supported. It says so and keeps the tab silent until you turn it off. We don't work around locks.
- **Phones.** Chrome on phones has no extensions like this one.
- **Singing.** It keeps voices, so it keeps singers.
- **Following a link to another website.** The sound stays cleaned, in quick mode. Click the button off and on for the cleanest voices there: Chrome only lets the extension touch the page you clicked on.
- **Whispering under loud music**, or several people shouting over it, can lose words.
- **Two tabs at once.** Starting it in a second tab stops it in the first, which is paused and muted.

## What it asks for, and why

| Permission | Why |
| --- | --- |
| `activeTab` | Work in the tab where you click the button, on the site you clicked on |
| `tabCapture` | Take over that tab's sound to clean it |
| `offscreen` | Clean the sound in a hidden page of its own |
| `scripting` | Hold the picture back and show the small sign |
| `storage` | Remember whether you prefer Cleanest or Quick |
| One other site at a time, *only if you allow it* | Holding the picture of a player from that site inside another page, or "No wait" there. "No wait" keeps the sound a page loads in memory in every tab of that site, also before you click the button |

## Check it yourself

You need [Node.js](https://nodejs.org) 22 or newer, FFmpeg for the test videos, and Chrome.

```
node tools/build.mjs
node --test test/sound.test.mjs
node test/browser/make-media.mjs
node --test test/browser/extension.test.mjs
```

The browser tests use the real models. On a slow or busy computer the cleanest mode never starts, so set `PRETEND=1` to put a stand-in where the big model goes and check everything around it.

[How it works](docs/how-it-works.md) explains the design. [spike/](spike/) holds the experiments behind it, and the scripts that made the numbers above.

## Credits

Built with Claude, Anthropic's AI, directed by [Rakeen](https://github.com/rakeenA). It stands on [SCNet](https://github.com/starrytong/SCNet), [FastEnhancer](https://github.com/aask1357/fastenhancer) and [ONNX Runtime](https://onnxruntime.ai); [who made what, and under which licence](THIRD_PARTY.md). The code here is [GPL-3.0](LICENSE).

An earlier version cleaned video files instead of websites. It is kept on the [`rebuild-v2`](https://github.com/rakeenA/halalvideomusicremover/tree/rebuild-v2) branch.

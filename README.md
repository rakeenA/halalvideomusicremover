# Halal Music Remover

**Watch any video without its music. The voices stay, on almost any website, and nothing leaves your computer.**

Click the button while a video plays. The music goes, the voices carry on, and the picture stays in step with them. No account, no upload, no links to paste.

- **Any site you can open in Chrome.** Not only YouTube: it works on the sound of the tab, whatever the website.
- **The clearest voices we could measure.** A real voice-separation model runs on your computer, and a second small one tidies up after it. See [the numbers](#how-good-is-it).
- **It never lets the music slip through.** If something breaks, or your computer can't keep up, the tab goes quiet and tells you. The original sound is never played instead.
- **Private.** The models are part of the extension. It never contacts a server, and it keeps no recording of what you watch.

**Everything that isn't a voice goes too.** Footsteps, rain, crowds and engines are removed or turned well down along with the music. Singing is a voice, so it stays: the extension takes out instruments, it doesn't judge songs.

## Install

It isn't in the Chrome Web Store yet, so it takes a few more clicks. You need Chrome, Edge, Brave or another Chromium browser, version 116 or newer, on a computer.

1. Download the newest **halal-music-remover** zip from [Releases](https://github.com/rakeenA/halalvideomusicremover/releases) and unzip it somewhere it can stay.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Choose **Load unpacked** and pick the unzipped `halal-music-remover` folder.
4. Click the puzzle piece next to the address bar, and pin **Halal Music Remover**.

## Use

Open a video and click the button, or press **Alt+Shift+M**. Click again to turn it off.

A small sign on the video says what is happening, and lets you choose between two ways of working:

| | Cleanest | Quick |
| --- | --- | --- |
| Voices | Clearest | A little less clear |
| Wait | Picture and sound run 2 to 3½ seconds late, together | Almost none |
| Used for | Lectures, news, documentaries, films | Shorts and reels, players inside other pages, slow computers |

It picks for you, and you can always choose Quick yourself. In Cleanest, every start and every jump takes those few seconds again, and the site's own progress bar runs that far ahead of the picture. Captions are held back with the picture on YouTube and other common players.

## How good is it?

@@NUMBERS@@

## What it can't do

- **Locked videos.** Netflix, Disney+ and other sites that lock their videos (DRM) aren't supported. It says so and stays off. We don't work around locks.
- **Phones.** Chrome on phones has no extensions like this one.
- **Singing.** It keeps voices, so it keeps singers.
- **Whispering under loud music**, or several people shouting over it, can lose words.
- **Two tabs at once.** Starting it in a second tab stops it in the first, and pauses the video there.

## What it asks for, and why

| Permission | Why |
| --- | --- |
| `activeTab` | Work in the tab where you click the button, and only from then on |
| `tabCapture` | Take over that tab's sound to clean it |
| `offscreen` | Clean the sound in a hidden page of its own |
| `scripting` | Hold the picture back and show the small sign |
| `storage` | Remember whether you prefer Cleanest or Quick |
| All sites, *only if you allow it* | Hold the picture of a player that sits inside another site's page |

## Check it yourself

You need [Node.js](https://nodejs.org) 22 or newer, FFmpeg for the test videos, and Chrome.

```
node tools/build.mjs
node --test test/sound.test.mjs
node test/browser/make-media.mjs
node --test test/browser/extension.test.mjs
```

[How it works](docs/how-it-works.md) explains the design. [spike/](spike/) holds the experiments behind it, and the scripts that made the numbers above.

## Credits

Built with Claude, Anthropic's AI, directed by [Rakeen](https://github.com/rakeenA). It stands on [SCNet](https://github.com/starrytong/SCNet), [FastEnhancer](https://github.com/aask1357/fastenhancer) and [ONNX Runtime](https://onnxruntime.ai); [who made what, and under which licence](THIRD_PARTY.md). The code here is [GPL-3.0](LICENSE).

An earlier version cleaned video files instead of websites. It is kept on the [`rebuild-v2`](https://github.com/rakeenA/halalvideomusicremover/tree/rebuild-v2) branch.

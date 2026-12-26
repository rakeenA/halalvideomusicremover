# Halal Music Remover

**Watch any video without its music. The voices stay, on almost any website, and nothing leaves your computer.**

A Chrome extension. Click the button while a video plays. The music goes, the voices carry on, and the picture stays in step with them. No account, no upload, no links to paste.

- **Made for any site you can open in Chrome.** It works on the sound of the tab, whatever the website. So far it has been tried briefly on YouTube, Facebook, Instagram reels and TikTok, and on our own test pages; see [what hasn't been tried](#what-hasnt-been-tried).
- **Clear voices.** A real voice-separation model runs on your computer, and a second small one tidies up after it. See [the numbers](#how-good-is-it).
- **When something goes wrong, it goes quiet.** If the engine breaks or your computer can't keep up, you hear silence, not the original. If cleaning ends without you asking for it, the tab is paused and muted.
- **Private.** The models are part of the extension. It never contacts a server, and nothing you watch is saved or sent. It only remembers your settings: that you agreed at the start, and Automatic or Always quick.

**Everything that isn't a voice goes too.** Footsteps, rain, crowds and engines are removed or turned well down along with the music. Singing is a voice, so it stays: the extension takes out instruments, it doesn't judge songs.

## Install

It isn't in the Chrome Web Store and there is no ready-made download yet, so you build it from this code. You need [Node.js](https://nodejs.org) 22 or newer, and Chrome 116 or newer on a computer. Other Chromium browsers, such as Edge and Brave, should work but haven't been tried.

1. Get this code (**Code**, then **Download ZIP**, or `git clone`) and put it somewhere it can stay.
2. In that folder, run `node tools/build.mjs`. It fetches one file set, ONNX Runtime Web, and checks its fingerprint.
3. Open `chrome://extensions` and switch on **Developer mode** (top right).
4. Choose **Load unpacked** and pick the `extension` folder.
5. A page opens that says what the extension uses. Read it and press **I agree, turn it on**. Until then the button only opens that page.
6. Click the puzzle piece next to the address bar, and pin **Halal Music Remover**.

## Use

Open a video and click the button, or press **Alt+Shift+M**. Click again to turn it off.

A small sign on the video says what is happening. The extension picks the better of two ways of working:

| | Cleanest | Quick |
| --- | --- | --- |
| Voices | Clearest | A little less clear |
| Wait | Picture and sound run 2 to 4 seconds late, together | Almost none |
| Used for | Lectures, news, documentaries, films | Shorts and reels, players inside other pages, slow computers |

- **Cleanest** takes those few seconds again at every start and jump, and when you come back to the tab. The site's progress bar runs that far ahead of the picture. Captions wait with the picture on YouTube and other common players.
- **Quick** can always be chosen: **More**, then **Always quick**.

## How good is it?

Fourteen 30-second clips, eight in English and six in South Asian languages, with music and sound effects, against [NoMusic](https://github.com/mohamedsadiqaguenaou/NoMusic), the best free extension we know that also works on any site. Typical result, worst clip in brackets.

| | Music left, speech over music | Voice clarity | Music left, film scenes | Voice clarity |
| --- | --- | --- | --- | --- |
| NoMusic 3.1.1 | -22.7 dB (-16.3) | 0.82 (0.63) | -26.9 dB (-17.3) | 0.53 (0.20) |
| **Cleanest** | **-26.8 dB (-20.1)** | **0.92 (0.83)** | **-27.5 dB (-20.9)** | **0.66 (0.43)** |
| Quick | -21.1 dB (-16.0) | 0.84 (0.69) | | |
| Quick, light model for very slow computers | -17.4 dB (-12.0) | 0.75 (0.63) | | |

Music left: -20 dB means a hundredth of its energy remains. Voice clarity (ESTOI) runs from 0 to 1.

**Cleanest keeps voices much clearer. On a slow or busy computer, NoMusic is as good or better:** there the extension uses Quick, which is about level with NoMusic, and on a very slow or busy one a lighter model, which is worse than NoMusic.

The table was scored from sound files. For Cleanest, the big model ran in Python, the way the extension runs it but hearing 0.3 seconds ahead instead of 0.2; the last steps, and all of Quick, are the extension's own code. Several clips share the same music, so this is fewer than fourteen different pieces.

**Live in Chrome.** Three of the clips were also played in Chrome and recorded as you would hear them, in the cleanest mode, on a laptop with an Intel i5-13420H that was about a third busy. NoMusic's numbers are from files of the same clips.

| | Music left, live | NoMusic | Voice clarity, live | NoMusic |
| --- | --- | --- | --- | --- |
| Speech over music | -27.5 dB | -19.3 dB | 0.91 | 0.81 |
| Speech over music, second clip | -30.2 dB | -26.8 dB | 0.92 | 0.79 |
| Film scene | -34.8 dB | -34.3 dB | 0.75 | 0.54 |

There were no gaps, picture and sound ran 3.1 seconds late together, and the scores were within 0.6 dB of the same clips' file scores. Fixes for busy computers were made after this recording, and it hasn't been repeated since.

## What hasn't been tried

- **Most websites, and long videos.** A test program tried a few videos: Facebook in the cleanest mode for 32 seconds, Instagram reels and TikTok in quick mode for 40 seconds, and YouTube for 10 seconds with the real voice model, because YouTube stops videos in the test browser. Mostly signed out. A nine-minute film played twice in quick mode, with 0.07 seconds of sound lost in all. The cleanest mode played one film for nearly nine minutes, then dropped to quick mode when the laptop got busy, with about 3 seconds of sound lost at that point.
- **A slow laptop.** We expect most to get Quick.
- **Nasheeds and other singing**, beyond one voices-only nasheed: the cleanest mode lost none of it but made it a little less clear (0.83, where 1 is untouched).
- **Quick mode on film scenes**, which is why its cells above are empty.

## What it can't do

- **In 3.0.2, double-clicking the icon in a second tab can bring back the first tab's music.** Click it once. The fix comes with 3.0.3.
- **Locked videos.** Netflix, Disney+ and other sites that lock their videos (DRM) aren't supported. It says so and keeps the tab silent until you turn it off. We don't work around locks.
- **Phones.** Chrome on phones has no extensions like this one.
- **Every last scrap of music.** Now and then half a second gets through softly, mostly just after the music starts or when the model takes an instrument for a voice.
- **Singing.** It keeps voices, so it keeps singers.
- **Quran recitation in quick mode.** Parts of long, held sounds are turned down: clarity was 0.73 to 0.77 on two recordings of one recitation, with 6 to 8% of its moments nearly lost. The cleanest mode is much gentler (0.96, about 2%). There is no music to remove, so it's best to turn the extension off.
- **Following a link to another website.** The sound stays cleaned, in quick mode. Click the button off and on for the cleanest voices there: Chrome only lets the extension touch the page you clicked on.
- **Whispering under loud music**, or several people shouting over it, can lose words.
- **A computer that is fully busy.** When even quick mode can't keep up, parts of the sound go missing, in gaps of about half a second. The sign says so. Music doesn't get through.
- **Two tabs at once.** Starting it in a second tab stops it in the first, which is paused and muted.

## What it asks for, and why

Chrome may warn that it can "read and change all your data on all websites". That is Chrome's wording for `tabCapture`, the permission to take over a tab's sound. The extension only works in the tab where you click it, unless you allow more.

| Permission | Why |
| --- | --- |
| `activeTab` | Work in the tab where you click the button, on the site you clicked on |
| `tabCapture` | Take over that tab's sound to clean it |
| `offscreen` | Clean the sound in a hidden page of its own |
| `scripting` | Hold the picture back and show the small sign |
| `storage` | Remember that you agreed, and whether you prefer Automatic or Always quick |
| One other site at a time, *only if you allow it* | Hold the picture of a player from that site inside another page |

Each time you turn it on, it plays one tone in the page: 0.03 seconds, very soft and too high for most people to hear. If the tone isn't picked up, the next page you open in that tab plays it once more. It is only there to time how late the sound arrives, so that picture and voices match.

## Check it yourself

You need Node.js, FFmpeg for the test videos, and Chrome.

```
node tools/build.mjs
node --test test/sound.test.mjs test/package.test.mjs
node test/browser/make-media.mjs
node --test test/browser/extension.test.mjs
```

The browser tests use the real models, in a copy of the extension with a few lines added so that they can listen in ([rig.mjs](test/helpers/rig.mjs)). The extension itself has no test tools in it. On a slow or busy computer the cleanest mode never starts, so set `PRETEND=1` to put a stand-in where the big model goes and check everything around it.

[How it works](docs/how-it-works.md) explains the design. [spike/](spike/) holds the experiments behind it, and the scripts that made the numbers above.

## Credits

Built with Claude, Anthropic's AI, directed by [Rakeen](https://github.com/rakeenA). It stands on [SCNet](https://github.com/starrytong/SCNet), [FastEnhancer](https://github.com/aask1357/fastenhancer) and [ONNX Runtime](https://onnxruntime.ai); [who made what, and under which licence](THIRD_PARTY.md).

The code here is [GPL-3.0](LICENSE). The models have their own terms. FastEnhancer's author says some of its training data was for non-commercial use, so **using its weights commercially is at your own risk**. This extension is free and sells nothing.

An earlier version cleaned video files instead of websites. It is kept on the [`rebuild-v2`](https://github.com/rakeenA/halalvideomusicremover/tree/rebuild-v2) branch.

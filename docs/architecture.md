# Architecture

How Live Music Remover works, and why it is built this way. For the tests and the measurements, see [testing.md](testing.md).

```
the tab ──sound──▶ worklet ──▶ worker: SCNet, then FastEnhancer, then the gate ──▶ worklet ──▶ your ears
        └─picture─▶ frames held on a canvas over the video, for just as long ──────────────▶ your eyes
```

## The one rule

**When cleaning ends without the viewer asking for it, the tab goes quiet. It never plays its music.** Capturing a tab makes this possible: from then on Chrome itself no longer plays it, and only what the extension plays is heard. A sample that isn't ready is silence. When the capture ends for any reason except the viewer's click, the tab is muted first and let go second. The one exception is a page where cleaning can't start at all.

## The parts

| Part | Runs in | Does |
| --- | --- | --- |
| [background.js](../extension/background.js) | Service worker | The icon. Starts and stops cleaning, mutes a tab that was left, asks for access. Chrome may put it to sleep at any time, so whatever must survive is in `storage.session` |
| [sound/offscreen.js](../extension/sound/offscreen.js) | Offscreen document | One session: holds the captured stream, picks the mode, watches whether the computer keeps up |
| [sound/worklet.js](../extension/sound/worklet.js) | Audio thread | Hands sound out in blocks of 512 samples and plays each cleaned sample exactly `delay` samples after it came in |
| [sound/engine.js](../extension/sound/engine.js), [voices-worker.js](../extension/sound/voices-worker.js) | Workers | The models. The big one has a worker of its own, so the sound never waits for it |
| [page/](../extension/page) | The page | Holds picture and captions back, shows the sign. Knows nothing about sound |
| [pages/](../extension/pages) | Extension pages | Welcome, access to one more site, and an apology when a page can't be cleaned |

`sound/` and `page/` use nothing of Chrome but messages, and a test keeps it that way, so they can be lifted into another extension.

## The details

**Asking first.** Until the viewer has pressed "I agree" on the [welcome page](../extension/pages/welcome.html), a click only opens that page. No sound is captured and no page is touched before.

**Sound.** Clicking the button lets the extension capture that tab's sound (`tabCapture`). From then on Chrome itself no longer plays the tab. Only what the extension plays is heard, which is why every failure ends in silence and not in music. An audio worklet hands the sound to a worker in blocks of 512 samples, and plays each cleaned sample exactly `delay` samples after it came in. A sample that isn't ready is silence.

**The big model** ([voices.js](../extension/sound/voices.js)) is SCNet, made for splitting songs. It needs a stretch of sound, so [slices.js](../extension/sound/slices.js) gives it the newest two seconds every 1 to 1.5 seconds and uses only a slice near the end, with 0.2 seconds after it so the model has heard what comes next. Neighbouring slices are cross-faded.

**The second pass** ([speech.js](../extension/sound/speech.js)) is FastEnhancer, a tiny model for noisy phone calls. It looks at what SCNet kept and says which parts are speech. The rest is turned down by 20 dB at most, so a mistake makes a voice softer but never swallows it.

**The gate** ([gate.js](../extension/sound/gate.js)) comes last. Where a small voice detector hears nobody and most of the sound was taken out, it silences what is left. After a silence, a faint sign of a voice opens it only partly, 12 dB down, because SCNet sometimes takes a scrap of music for a voice.

**A voice with nothing behind it.** The second pass doesn't know long, recited sounds, and used to swallow parts of them. SCNet takes almost nothing out of a lone voice, so when that has lasted five seconds and a voice is still heard, SCNet's own sound is used and the second pass stands back ([chain.js](../extension/sound/chain.js)). At the first sign of music it is back, a quarter of a second ahead of what you hear. Quick mode has no SCNet to ask, so it can't do this.

**When the computer is busy.** Before each slice, the worker checks whether SCNet would finish in time. If not, FastEnhancer alone cleans that slice, without the 20 dB limit. If this keeps happening, or the sound has holes for a few seconds, the extension moves to quick mode, says so, and times the computer again later. If even quick mode can't keep up, [quick.js](../extension/sound/quick.js) lets go of what waited too long and goes on with the newest sound, so there are short gaps instead of one long silence. The sign then says that parts are missing.

**How long the delay is.** At the start, the worker times SCNet on this computer and picks the shortest plan it can keep ([plan.js](../extension/sound/plan.js)). If even the longest won't do, it uses quick mode: FastEnhancer alone, 0.13 seconds behind, or up to 0.46 when the computer is busy.

**Picture.** [hold.js](../extension/page/hold.js) takes each frame as the page shows it, and draws it on a canvas over the video when its sound is due. Frames are drawn and thrown away. They are never read, saved or sent. Pausing stops both clocks, and the sound stands still with them. It keeps an ear open: if something can be heard all the same, from a player it cannot see, it cleans that in quick mode. Jumping empties both queues. Memory is capped by making frames smaller, or keeping every second one at 60 frames a second.

**Captions.** The browser's own caption tracks are drawn again at the right moment. For players that draw captions as part of the page, the caption box is copied and replayed late.

## What Chrome taught us

- Chrome refuses tab capture from a cross-origin isolated page, but still lets extension pages share memory between threads.
- Tab sound arrives about 0.1 seconds after its picture, and slips by about 9 ms now and then. The picture is held longer to make up for it. How much is timed with one short, very high tone when cleaning is turned on; later pages in the tab use the same value. If the tone isn't heard, it is played once more, five seconds later.
- SCNet is slower on laptop graphics than on the processor: its recurrent layers alone take 3 seconds per 2-second window on Intel graphics.
- A tab can't be unmuted while it is captured, and Chrome can bring back an old mute when the capture ends. So the mute is lifted just before the capture, and once more after it.
- Facebook mutes a video when anything but its own player starts it. After the extension's own short pause, [still.js](../extension/page/still.js) puts the sound back as it was, unless the viewer muted it.
- Windows runs background programs at a fraction of their speed while nobody touches the computer, so any overnight timing has to ask for full speed.

## Not in here: no wait

Streaming players load their sound ahead of time, so it could be cleaned before it is due, and nothing would run late. That works with a stand-in for the big model but was never proven with the real one, so it was taken out in 3.0.2. The code is in the history, up to commit `9a7862e`.

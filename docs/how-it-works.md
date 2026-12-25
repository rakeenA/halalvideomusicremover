# How it works

```
the tab ──sound──▶ worklet ──▶ worker: SCNet, then FastEnhancer ──▶ worklet ──▶ your ears
        └─picture─▶ frames held on a canvas over the video, for just as long
```

**Sound.** Clicking the button lets the extension capture that tab's sound (`tabCapture`). From then on Chrome itself no longer plays the tab. Only what the extension plays is heard, which is why every failure ends in silence and not in music. An audio worklet hands the sound to a worker in blocks of 512 samples, and plays each cleaned sample exactly `delay` samples after it came in. A sample that isn't ready is silence.

**The big model** ([voices.js](../extension/sound/voices.js)) is SCNet, made for splitting songs. It needs a stretch of sound, so [slices.js](../extension/sound/slices.js) gives it the newest two seconds every 1 to 1.5 seconds and uses only a slice near the end, with 0.2 seconds after it so the model has heard what comes next. Neighbouring slices are cross-faded.

**The second pass** ([speech.js](../extension/sound/speech.js)) is FastEnhancer, a tiny model for noisy phone calls. It looks at what SCNet kept and says which parts are speech. The rest is turned down by 20 dB at most, so a mistake makes a voice softer but never swallows it.

**The gate** ([gate.js](../extension/sound/gate.js)) comes last. Where a small voice detector hears nobody and most of the sound was taken out, it silences what is left. After a silence, a faint sign of a voice opens it only partly, 12 dB down, because SCNet sometimes takes a scrap of music for a voice.

**A voice with nothing behind it.** The second pass doesn't know long, recited sounds, and used to swallow parts of them. SCNet takes almost nothing out of a lone voice, so when that has lasted five seconds and a voice is still heard, SCNet's own sound is used and the second pass stands back ([chain.js](../extension/sound/chain.js)). At the first sign of music it is back, a quarter of a second ahead of what you hear. Quick mode has no SCNet to ask, so it can't do this.

**No wait.** Streaming players hand their sound to the browser in pieces, well ahead of time. Where the viewer allowed it, [tap.js](../extension/page/tap.js) sees those pieces as the page passes them on. [containers.js](../extension/sound/containers.js) finds the pieces and their times in the MP4 or WebM stream, the browser decodes them, and [early.js](../extension/sound/early.js) cleans up to eight seconds ahead. The worklet then plays each sample when the video gets there, following the video's own frame times. Until the early sound is ready, and wherever it has a hole, quick mode's live sound fills in. Locked (encrypted) sound can't be decoded this way, and we don't try.

**When the computer is busy.** Before each slice, the worker checks whether SCNet would finish in time. If not, FastEnhancer alone cleans that slice, without the 20 dB limit. If this keeps happening, or the sound has holes for a few seconds, the extension moves to quick mode, says so, and times the computer again later.

**How long the delay is.** At the start, the worker times SCNet on this computer and picks the shortest plan it can keep ([plan.js](../extension/sound/plan.js)). If even the longest won't do, it uses quick mode: FastEnhancer alone, about 0.07 seconds behind.

**Picture.** [hold.js](../extension/page/hold.js) takes each frame as the page shows it, and draws it on a canvas over the video when its sound is due. Frames are drawn and thrown away. They are never read, saved or sent. Pausing stops both clocks. Jumping empties both queues. Memory is capped by making frames smaller, or keeping every second one at 60 frames a second.

**Captions.** The browser's own caption tracks are drawn again at the right moment. For players that draw captions as part of the page, the caption box is copied and replayed late.

**What it learned the hard way**
- Chrome refuses tab capture from a cross-origin isolated page, but still lets extension pages share memory between threads.
- Tab sound arrives about 0.1 seconds after its picture, and slips by about 9 ms now and then. The picture is held by 0.1 seconds more to make up for it.
- SCNet is slower on laptop graphics than on the processor: its recurrent layers alone take 3 seconds per 2-second window on Intel graphics.
- Facebook mutes a video when anything but its own player starts it. After the extension's own short pause, [still.js](../extension/page/still.js) puts the sound back as it was, unless the viewer muted it.
- Windows runs background programs at a fraction of their speed while nobody touches the computer, so any overnight timing has to ask for full speed.

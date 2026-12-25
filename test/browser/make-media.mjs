// Makes the test videos with FFmpeg: a spoken word and a white flash together every two seconds, over a pulsing hiss.
// Add --again to make them anew. Nothing here is a recording of anyone or anything.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
const out = "test/browser/media";
mkdirSync(out, { recursive: true });
const run = (name, args) => (existsSync(`${out}/${name}`) && !process.argv.includes("--again")) || execFileSync("ffmpeg", ["-v", "error", "-y", ...args, `${out}/${name}`], { stdio: "inherit" });
const seconds = 40;
const word = "flite=text='go go now':voice=rms,aresample=48000,silenceremove=start_periods=1:start_threshold=-35dB,apad,atrim=0:2,aloop=loop=-1:size=96000";
// Stands in for music: a pulsing hiss, like brushes on a drum.
const hum = "anoisesrc=color=pink:amplitude=0.35:sample_rate=48000:seed=7,tremolo=f=4:d=0.8";
const picture = `color=c=0x203040:s=640x360:r=30,drawbox=x=0:y=0:w=iw:h=ih:c=white:t=fill:enable='lt(mod(t,2),0.4)'`;
const coded = ["-c:v", "libvpx", "-b:v", "600k", "-deadline", "realtime", "-cpu-used", "8", "-g", "30", "-c:a", "libopus", "-b:a", "128k"];
run("words.webm", ["-f", "lavfi", "-t", seconds, "-i", picture, "-f", "lavfi", "-t", seconds, "-i", word, ...coded, "-shortest"].map(String));
run("words-hum.webm", ["-f", "lavfi", "-t", seconds, "-i", picture, "-f", "lavfi", "-t", seconds, "-i", word, "-f", "lavfi", "-t", seconds, "-i", hum, "-filter_complex", "[1][2]amix=inputs=2:normalize=0[a]", "-map", "0:v", "-map", "[a]", ...coded].map(String));
run("hum.webm", ["-f", "lavfi", "-t", seconds, "-i", picture, "-f", "lavfi", "-t", seconds, "-i", hum, ...coded].map(String));
run("ahead-audio.webm", ["-i", `${out}/words-hum.webm`, "-vn", "-c:a", "copy", "-f", "webm", "-cluster_time_limit", "1000", "-dash", "1"]);
run("ahead-video.webm", ["-i", `${out}/words-hum.webm`, "-an", "-c:v", "copy", "-f", "webm", "-dash", "1"]);
run("ahead-audio.mp4", ["-i", `${out}/words-hum.webm`, "-vn", "-c:a", "aac", "-b:a", "128k", "-movflags", "+frag_keyframe+empty_moov+default_base_moof", "-frag_duration", "1000000"]);
console.log("media ready");

#!/bin/sh
cd "$(dirname "$0")/.."; L=spike/results/turns
PRETEND=1 SHOT=$L/youtube.jpg timeout 110 node test/try.mjs "https://www.youtube.com/watch?v=aqz-KE-bpKQ" 40 > $L/youtube.log 2>&1
PRETEND=1 TAP=1 SHOT=$L/youtube-early.jpg timeout 110 node test/try.mjs "https://www.youtube.com/watch?v=aqz-KE-bpKQ" 40 > $L/youtube-early.log 2>&1

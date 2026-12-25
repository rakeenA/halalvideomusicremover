#!/bin/sh
# Everything that needs a quiet computer, the most important first.
cd "$(dirname "$0")/.."; L=spike/results/turns; date > $L/window2.log
timeout 130 node spike/live-extension.mjs speech-dnr-eng-000000 real >> $L/window2.log 2>&1
timeout 130 node spike/live-extension.mjs film-dnr-eng-000001 real >> $L/window2.log 2>&1
CORES=4 timeout 130 node spike/live-extension.mjs speech-dnr-eng-000000 four-small >> $L/window2.log 2>&1
CORES=2 timeout 130 node spike/live-extension.mjs speech-dnr-eng-000000 two-small >> $L/window2.log 2>&1
date >> $L/window2.log
timeout 420 node --test --test-reporter=spec test/browser/extension.test.mjs > $L/browser5.log 2>&1; date >> $L/window2.log

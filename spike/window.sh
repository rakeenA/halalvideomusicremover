#!/bin/sh
# Everything that needs a quiet computer, in one go.
cd "$(dirname "$0")/.."; L=spike/results/turns; date > $L/window.log
timeout 330 node --test --test-reporter=spec test/browser/extension.test.mjs > $L/browser.log 2>&1; date >> $L/window.log
timeout 110 node spike/live-extension.mjs speech-dnr-eng-000000 real >> $L/window.log 2>&1
timeout 110 node spike/live-extension.mjs film-dnr-eng-000001 real >> $L/window.log 2>&1
CORES=4 timeout 110 node spike/live-extension.mjs speech-dnr-eng-000000 four-small >> $L/window.log 2>&1
CORES=2 timeout 110 node spike/live-extension.mjs speech-dnr-eng-000000 two-small >> $L/window.log 2>&1
date >> $L/window.log

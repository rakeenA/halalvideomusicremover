#!/bin/sh
cd "$(dirname "$0")/.."
$QUEUE node --test --test-reporter=spec test/browser/extension.test.mjs > spike/results/turns/browser4.log 2>&1
cd spike
sh batches.sh "ours-clean" speech >> results/batches.log 2>&1
sh batches.sh "ours-quick" speech,music >> results/batches.log 2>&1
sh batches.sh "nomusic" music >> results/batches.log 2>&1
sh batches.sh "ours-clean" film >> results/batches.log 2>&1

#!/bin/sh
# One job of ours at a time: the browser tests, then the comparison, a few minutes each.
cd "$(dirname "$0")/.."
Q="$QUEUE"
$Q node --test --test-reporter=spec test/browser/extension.test.mjs > spike/results/turns/browser.log 2>&1
cd spike; O="scnet-88q/1/0.3"
sh batches.sh "nomusic,$O>s44>20" speech,film > results/batches.log 2>&1
sh batches.sh "nomusic,$O>s44>20,$O" voice,music >> results/batches.log 2>&1
sh batches.sh "fe-s44,fe-t44,$O>t44>20" speech,film,voice,music >> results/batches.log 2>&1

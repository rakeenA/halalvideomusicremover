#!/bin/sh
cd "$(dirname "$0")"
sh batches.sh "ours-clean" film >> results/batches.log 2>&1
sh batches.sh "nomusic,ours-quick" music >> results/batches.log 2>&1
sh batches.sh "ours-quick" film >> results/batches.log 2>&1
sh batches.sh "nomusic,ours-clean,ours-quick" voice >> results/batches.log 2>&1

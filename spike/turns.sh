#!/bin/sh
cd "$(dirname "$0")"
sh batches.sh "ours-clean,ours-quick" music,speech > results/batches.log 2>&1
sh batches.sh "nomusic" music,film >> results/batches.log 2>&1
sh batches.sh "ours-clean,ours-quick" film,voice >> results/batches.log 2>&1
sh batches.sh "nomusic,ours-light" voice,music,speech,film >> results/batches.log 2>&1

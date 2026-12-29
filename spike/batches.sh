#!/bin/sh
# Works through a comparison a few minutes at a time, giving the shared queue its turns back in between.
# sh batches.sh "<methods>" [scenes]
C=$(printf 'dnr/eng/%06d,' 0 1 2 3 4 5 6 7; printf 'dnr/inc/%06d,' 0 1 2 3 4 5)
while :; do
  $QUEUE ../.venv/Scripts/python.exe compare.py "$1" "${C%,}" "${2:-speech,film,voice,music}" ${SECONDS_EACH:-420}
  [ $? -eq 75 ] || break
  sleep 20
done

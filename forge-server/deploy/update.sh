#!/usr/bin/env bash
# Nightly: fetch the latest code, rebuild the image with the latest Forge and switch over once no game
# is running (waits up to 3 hours, then tries again the next night).
set -euo pipefail
DIR=${DIR:-/opt/commandzone}
BRANCH=${BRANCH:-main}
cd "$DIR"
git fetch -q --depth 1 origin "$BRANCH" && git checkout -q -B "$BRANCH" FETCH_HEAD
cd forge-server/deploy
docker compose build --pull forge
for _ in $(seq 1 36); do
  games=$(docker compose exec -T forge node -e "fetch('http://127.0.0.1:8080/health').then(r=>r.json()).then(j=>console.log(j.games))" 2>/dev/null || echo 0)
  if [ "${games:-0}" = 0 ]; then
    docker compose up -d
    docker image prune -f >/dev/null
    echo "updated: $(docker compose exec -T forge cat /opt/forge/forge-build.txt 2>/dev/null | tr '\n' ' ')"
    exit 0
  fi
  sleep 300
done
echo "games still running – update postponed"

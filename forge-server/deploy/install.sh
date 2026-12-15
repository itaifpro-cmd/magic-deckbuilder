#!/usr/bin/env bash
# Sets up the Command Zone Forge server on a fresh Ubuntu machine (made for Oracle Cloud "Always Free",
# Ampere A1). Run as root:
#   curl -fsSL https://raw.githubusercontent.com/itaifpro-cmd/magic-deckbuilder/main/forge-server/deploy/install.sh | sudo bash
# Optional: DOMAIN=forge.example.org (default: <ip>.sslip.io), BRANCH=main, MAX_GAMES=8.
# Running it again updates the server.
set -euo pipefail

REPO=${REPO:-https://github.com/itaifpro-cmd/magic-deckbuilder}
BRANCH=${BRANCH:-main}
DIR=/opt/commandzone
FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID:-magic-deckbuilder-b4dfe}
ALLOWED_ORIGINS=${ALLOWED_ORIGINS:-https://commandzone.web.app,https://magic-deckbuilder-b4dfe.web.app,https://magic-deckbuilder-b4dfe.firebaseapp.com}

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo starten."; exit 1; }

say "Pakete installieren (Docker, Git)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-v2 docker-buildx git curl iptables-persistent >/dev/null
systemctl enable --now docker >/dev/null

say "Ports 80 und 443 in der Firewall des Servers öffnen"
# Oracle's Ubuntu images only let SSH in; the rules are saved so they survive a restart
for port in 80 443; do
  if ! iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
    # insert before Oracle's final REJECT rule, otherwise append
    pos=$(iptables -L INPUT --line-numbers -n | awk '$2=="REJECT"{print $1; exit}')
    if [ -n "$pos" ]; then iptables -I INPUT "$pos" -p tcp --dport "$port" -m state --state NEW -j ACCEPT
    else iptables -A INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT; fi
  fi
done
netfilter-persistent save >/dev/null 2>&1 || true

say "Code holen ($BRANCH)"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch -q --depth 1 origin "$BRANCH" && git -C "$DIR" checkout -q -B "$BRANCH" FETCH_HEAD
else
  git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$DIR"
fi
cd "$DIR/forge-server/deploy"

if [ -z "${DOMAIN:-}" ]; then
  [ -f .env ] && DOMAIN=$(sed -n 's/^DOMAIN=//p' .env)
fi
if [ -z "${DOMAIN:-}" ]; then
  IP=$(curl -fsS https://api.ipify.org)
  DOMAIN="${IP//./-}.sslip.io"
fi
cat > .env <<ENV
DOMAIN=$DOMAIN
FIREBASE_PROJECT_ID=$FIREBASE_PROJECT_ID
ALLOWED_ORIGINS=$ALLOWED_ORIGINS
MAX_GAMES=${MAX_GAMES:-8}
MAX_GAMES_PER_USER=${MAX_GAMES_PER_USER:-2}
ENV

say "Forge bauen – beim ersten Mal etwa 10–20 Minuten"
docker compose build --pull
docker compose up -d

say "Nächtliche Aktualisierung einrichten (neue Karten und Regelkorrekturen von Forge)"
install -m 755 update.sh /usr/local/bin/commandzone-forge-update
cat > /etc/systemd/system/commandzone-forge-update.service <<UNIT
[Unit]
Description=Command Zone Forge server: rebuild with the latest Forge
[Service]
Type=oneshot
Environment=DIR=$DIR BRANCH=$BRANCH
ExecStart=/usr/local/bin/commandzone-forge-update
UNIT
cat > /etc/systemd/system/commandzone-forge-update.timer <<UNIT
[Unit]
Description=Nightly Forge update
[Timer]
OnCalendar=*-*-* 04:17
RandomizedDelaySec=20m
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now commandzone-forge-update.timer >/dev/null

say "Warte auf das HTTPS-Zertifikat"
for _ in $(seq 1 60); do
  if curl -fsS "https://$DOMAIN/health" >/dev/null 2>&1; then break; fi
  sleep 5
done
if curl -fsS "https://$DOMAIN/health"; then
  echo
  say "Fertig! Adresse für die App:  wss://$DOMAIN/play"
else
  echo
  echo "Der Server läuft, ist aber von außen noch nicht erreichbar."
  echo "Prüfe in der Oracle-Konsole, ob die Ports 80 und 443 freigegeben sind (Security List), und starte dieses Skript dann erneut."
  echo "Logs: cd $DIR/forge-server/deploy && docker compose logs --tail 50"
fi

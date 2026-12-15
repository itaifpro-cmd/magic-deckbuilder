# Forge-Server

Spielt Partien mit der Regel-Engine von [Forge](https://github.com/Card-Forge/forge) statt mit der Engine im Browser. Die App bleibt die Oberfläche; Forge rechnet Regeln, Trigger und KI.

```
App (Browser) ──WebSocket /play──▶ Gateway (Node) ──WebSocket──▶ Forge-Prozess (Java), einer pro Partie
```

- **Gateway** (`gateway/`): meldet den Spieler an (Firebase-ID-Token), startet pro Partie einen Forge-Prozess mit eigenem Profil, richtet den Commander-Tisch ein (Decklisten, KI-Gegner) und reicht danach Forges Spielprotokoll durch. Lobby-, Deck- und Entwickler-Befehle erreichen Forge nur über das Gateway.
- **Forge** (`forge-gui-web`): Forges Web-Modul. Es liegt bisher auf einem eigenen Branch; der Build führt den aktuellen `master` hinein. Gelingt das nicht, nimmt er den Code des Branches und die Kartendaten (Skripte, Sets, Token, Formate) aus `master`, damit neue Karten trotzdem ankommen. Welche Variante gebaut wurde, steht in `/opt/forge/forge-build.txt`.

## Bauen und starten

```bash
docker build -t commandzone-forge forge-server
docker run -d --name forge -p 8080:8080 \
  -e FIREBASE_PROJECT_ID=<projekt-id> \
  -e ALLOWED_ORIGINS=https://commandzone.web.app \
  commandzone-forge
```

| Variable | Standard | Bedeutung |
|---|---|---|
| `FIREBASE_PROJECT_ID` | leer | Ohne: keine Anmeldung (nur für lokale Entwicklung). |
| `ALLOWED_ORIGINS` | leer | Erlaubte Seiten für die WebSocket-Verbindung, kommagetrennt. |
| `MAX_GAMES` | 8 | Gleichzeitige Partien (je ca. 1 GB RAM). |
| `MAX_GAMES_PER_USER` | 2 | Ältere Partien desselben Spielers werden beendet. |
| `GRACE_MINUTES` | 20 | So lange wartet eine Partie auf einen getrennten Browser. |
| `JAVA_OPTS` | `-Xmx1200m -XX:+UseSerialGC` | Speicher pro Forge-Prozess. |
| `FORGE_LANGUAGE` | `de-DE` | Sprache der Forge-Hinweise. |

Die App findet den Server über `VITE_FORGE_URL` (z. B. `wss://forge.example.org/play`). Im Dev-Modus (`npm run dev`) nimmt sie ohne diese Variable `ws://127.0.0.1:8787/play`; zum Testen lässt sich die Adresse auch im Browser setzen: `localStorage.setItem('mf-forge-url', 'wss://…/play')`.

In der App wählt man unter Einstellungen → Spiel → Regel-Engine zwischen Forge (Standard, sobald ein Server eingerichtet ist) und der eingebauten Engine. Ist der Forge-Server nicht erreichbar, startet die Partie mit der eingebauten Engine.

### So spielt unser Tisch mit Forge

- `src/forge/session.ts` hält die Verbindung und spiegelt Forges Objekte (Spiel, Spieler, Karten, Stapel).
- `src/forge/adapter.ts` baut daraus den gewohnten `GameState`. Der Tisch zeigt nur, was Forge als sichtbar meldet: Das Protokoll trägt auch die Namen verdeckter Karten mit.
- Fragen von Forge, die auf dem Tisch beantwortet werden (Angreifer, Blocker, Ziele, Kosten), erscheinen als Hinweiszeile; leuchtende Karten und Spieler sind anklickbar, die große Taste ist Forges OK. Angreifer lassen sich auch auf einen Gegner ziehen.
- Forges Dialogfragen (Optionen, Zahlen, Karten wählen, Reihenfolge) nutzen unsere vorhandenen Dialoge.
- Karten von Hand verschieben geht in Forge-Partien nicht – die Regeln macht Forge.

## Lokal entwickeln

```bash
cd forge-server/gateway && npm install
PORT=8787 FORGE_HOME=<forge-checkout> FORGE_JAR=<forge-checkout>/forge-gui-web/target/forge-gui-web-<version>-jar-with-dependencies.jar npm start
npm run smoke   # 4-Spieler-Partie anlegen und ein paar Züge spielen lassen
```

## Hosting

Gedacht für einen kleinen Linux-Server mit Docker, z. B. Oracle Cloud „Always Free“ (ARM, bis 24 GB RAM). Davor gehört ein Reverse-Proxy mit TLS (z. B. Caddy), damit die App per `wss://` verbinden kann. Neue Forge-Stände kommen mit jedem neuen Build des Images.

## Gemessen (Dezember 2026)

- Image ca. 1 GB, Forge-Start ca. 4–5 s, Partie mit 4 Spielern nach ca. 9 s spielbereit.
- Arbeitsspeicher pro Partie ca. 0,75–1,1 GB.

## Hinweise

- Forge schickt jedem Spieler auch verdeckte Informationen (z. B. Bibliotheken der Gegner). Gegen die KI ist das egal, bei Partien gegen Menschen könnte man so schummeln.
- Forge steht unter der GPL‑3.0; das Image enthält Forge unverändert.

## Hosting on Oracle Cloud (Always Free)

`deploy/` holds everything for one Ubuntu VM (made for Oracle's free Ampere A1 machine, 4 OCPU / 24 GB):
Forge and the gateway in Docker, Caddy in front with an automatic Let's Encrypt certificate for
`<ip-with-dashes>.sslip.io` (no domain of your own needed), and a nightly systemd timer that rebuilds the
image with the latest Forge and switches over once no game is running.

1. Create an instance: Ubuntu 24.04, shape VM.Standard.A1.Flex (4 OCPU, 24 GB), with a public IP.
2. In the instance's subnet → Security List, add ingress rules for TCP 80 and 443 from 0.0.0.0/0.
3. Over SSH (or Cloud Shell), run:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/itaifpro-cmd/magic-deckbuilder/main/forge-server/deploy/install.sh | sudo bash
   ```

   (`BRANCH=…` picks another branch; `DOMAIN=…` uses your own domain.) The script ends with the address for
   the app, `wss://<host>/play`.
4. Set it as the GitHub Actions variable `VITE_FORGE_URL`; the next deploy of `main` uses it.

Running `install.sh` again updates the setup. Logs: `cd /opt/commandzone/forge-server/deploy && sudo docker compose logs -f`.
The gateway only accepts the app's origins and signed-in Firebase users (`FIREBASE_PROJECT_ID`, `ALLOWED_ORIGINS`).

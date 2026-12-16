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

## Hosting on Cloud Run (Google Cloud, same project as Firebase)

The server runs as the Cloud Run service `forge` (europe-west1) in the Firebase project. The instance keeps its
CPU while it runs (Forge works on while no browser is connected) and stops about 15 minutes after the
last game; the monthly free tier covers roughly 20 hours of running time with the chosen size (2 vCPU,
6 GiB, up to 4 games at a time), beyond that it costs about 0.17 USD an hour.

- One-time setup (project on the Blaze plan): run `cloudrun/setup.sh` in Google Cloud Shell. It enables
  the APIs, creates the image repository (keeps the 3 newest images), a deploy account for GitHub
  (keyless, Workload Identity Federation, only this repository), a runtime account without rights and a
  budget alert.
- Then set the repository variable `FORGE_CLOUD_RUN=true`. `.github/workflows/forge-server.yml` builds the
  image with the latest Forge every night (and on changes to `forge-server/`), waits until no game is
  running and deploys. Its summary shows the address for the app.
- The app uses that address (`src/forge/config.ts`, currently `wss://forge-47r4c6egoa-ew.a.run.app/play`);
  the repository variable `VITE_FORGE_URL` overrides it at build time.

Cloud Run ends a connection after 60 minutes at the latest; the app then reattaches to its game on its
own (`ForgeSession` reconnects with growing pauses and sends `gw.resume`). The service has at most one
instance, so a reconnect always reaches the process that holds the game.

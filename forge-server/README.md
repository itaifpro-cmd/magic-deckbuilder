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

Die App findet den Server über `VITE_FORGE_URL` (z. B. `wss://forge.example.org/play`).

## Lokal entwickeln

```bash
cd forge-server/gateway && npm install
FORGE_HOME=<forge-checkout> FORGE_JAR=<forge-checkout>/forge-gui-web/target/forge-gui-web-<version>-jar-with-dependencies.jar npm start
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

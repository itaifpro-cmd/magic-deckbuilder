# Command Zone

Commander-Decks bauen, Commander entdecken und **gegen KI-Gegner spielen** – als installierbare Web-App (PWA) für Desktop und Smartphone.

**Live:** <https://commandzone.web.app>

- **Commander & Karten entdecken** – live aus Scryfall (immer aktuelle Sets und Karten), Beliebtheit, Durchschnittsdecks und echte Spieler-Decks von EDHREC.
- **Karten-Bibliothek** – alle Karten wie im Deck-Editor gruppiert (Typ, Manawert, Farbe, Seltenheit), mit Kategorien Top-Karten, Game Changer, Mana & Ramp, Länder, Combos, Salzigste, Gebannt, Companions, Tags & Themen und Neu. Commander nach Anzahl EDHREC-Decks sortierbar. Kartendetails mit EDHREC-Statistiken (Inklusion, Commander, Combos, ähnliche Karten, Preise).
- **Kartenbilder** – Lieblingsdrucke überall, sonst wahlweise Standard oder besondere Rahmen (Full Art, randlos, Showcase, Extended Art) und eine Dia-Show durch die Artworks. In Franchise-Suchen gilt das alles nur für Drucke aus dem Franchise (auch deine Lieblingsdrucke daraus).
- **Franchise-Decks** – auf der Commander-Seite ein Deck zu 100 % aus einem Franchise bauen (das Franchise des Commanders ist vorausgewählt): die meistgespielten Karten, die es dort gibt, alle im Franchise-Druck. Suche und Empfehlungen im Editor bleiben dann im Franchise.
- **Spielstil auf einen Blick** – Deck-Editor, Deck-Ansicht und Precons zeigen, wie sich ein Deck spielt: Aggro, Midrange, Kontrolle, Ramp oder Combo, die Hauptthemen (z. B. +1/+1-Marken, Spielmarken, Friedhof, Stammes-Decks) mit einer Erklärung für Einsteiger und Beispielkarten, dazu Tempo, Interaktion und Komplexität. Geschätzt aus den Kartentexten (`src/lib/playstyle.ts`). In der Precon-Übersicht als Chips auf den Kacheln, filterbar nach Spielweise, Thema und „Einsteigerfreundlich“ und gruppierbar nach Spielweise.
- **Deckbuilder** – Karten per Drag & Drop, Statistiken, Mana-Kurve, Bracket aus den Karten erkannt (Game Changer, Landzerstörung, Extra-Züge, Combos) und einstellbar, Empfehlungen und Cut-Kandidaten, Probehand, Import und Export (Moxfield, Archidekt, Arena).
- **Decks zeigen** – jedes Deck ist privat, per Link sichtbar oder öffentlich. Öffentliche Decks stehen unter Entdecken → Community und sind auch ohne Konto lesbar.
- **Spielen** – Commander mit 2–4 Spielern gegen KI-Gegner mit eigener Persönlichkeit. Regeln werden automatisch angewendet, alles per Drag & Drop. Braucht ein Konto; Spielstände liegen auf dem Gerät, du kannst also jederzeit weiterspielen Kampfvorschau beim Angreifen und Blocken (wer stirbt, Leben danach), Rückgängig und Wiederherstellen über alle Entscheidungen, KI anhalten. Manueller Modus: Kartenmenü, Drag & Drop und Tastenkürzel (Maus über Karte, z. B. U = +1/+1-Marke, D = duplizieren; frei belegbar) auch für die Karten der KI.
- **News & Sets** – aktuelle Meldungen, kommende Sets, Bannliste und Game Changers.

## Entwicklung

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Engine-Tests (vitest)
npm run build      # Produktions-Build nach dist/
```

Netzwerk-Integrationstest der Engine (echte EDHREC-Decks, KI gegen KI):

```bash
NETWORK=1 npx vitest run src/engine
```

### Spielstil der Precons aktualisieren

Die Precon-Übersicht liest die Spielstile aus `src/data/preconPlaystyles.json`, damit sie nicht alle Decklisten live laden muss. Nach neuen Precons oder nach Änderungen an `src/lib/playstyle.ts` (dann auch `PLAYSTYLE_VERSION` erhöhen) neu erzeugen:

```bash
npm run precon-playstyles   # EDHREC + Scryfall, dauert etwa 1 Minute
```

Precons, die in der Datei noch fehlen, ermittelt die App bis dahin selbst im Hintergrund und merkt sie sich auf dem Gerät.

## Deployment

`main` wird per GitHub Actions auf Firebase Hosting veröffentlicht (`.github/workflows/firebase.yml`) – live unter <https://commandzone.web.app>. Einrichtung siehe `FIREBASE.md`.
Die App nutzt Hash-Routing und relative Pfade, läuft also auf jedem statischen Hosting (Netlify, Vercel, Cloudflare Pages …).

**Als App installieren:** Seite im Browser öffnen → „Zum Home-Bildschirm“ (iOS/Android) bzw. Installieren-Symbol in der Adressleiste (Chrome/Edge).

### Deck-Proxy (Spieler-Decks in der App)
Optional. Ein kleiner Cloudflare Worker (`worker/`) liest die Kartenlisten einzelner EDHREC-Spieler-Decks, damit sie direkt in der App angezeigt werden. Workflow `.github/workflows/worker.yml` deployt ihn, sobald die Secrets `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID` gesetzt sind; die App findet ihn über die Variable `VITE_DECK_PROXY_URL`. Einrichtung: [`worker/README.md`](worker/README.md).

### Firebase (Konten, Sync, Teilen, Hosting)
Nötig zum Speichern: Decks, Lieblingsdrucke, Favoriten, Spielen und eigene Artworks gibt es nur mit Konto. Ohne Konfiguration kann man nur ansehen und Decks ausprobieren. Einrichtung Schritt für Schritt: [`FIREBASE.md`](FIREBASE.md).

Decks, Lieblingsdrucke, Favoriten und KI-Spieler liegen **nur in Firestore** – auf dem Gerät wird davon nichts gespeichert, die Stores sind eine Ansicht der Cloud-Dokumente (`src/lib/cloud/sync.ts`). Gelöscht wird ein Deck nur durch „Löschen“; das Dokument behält das Deck (Papierkorb unter „Meine Decks“, 30 Tage). Die Firestore-Regeln lehnen Schreibvorgänge ab, die ein Deck leeren würden. Spielstände und eigene Artworks bleiben auf dem Gerät.

Lokal gegen die Emulatoren entwickeln: `firebase emulators:start --only firestore,auth --project demo-cz`, dann `VITE_FIREBASE_EMULATOR=1 VITE_FIREBASE_PROJECT_ID=demo-cz npm run dev`.
Workflow `.github/workflows/firebase.yml` deployt App + `firestore.rules`, sobald das Secret `FIREBASE_SERVICE_ACCOUNT` gesetzt ist.

## Architektur

```
src/
  engine/        Regel-Engine (rein, serialisierbar): Zustand, Aktionen, Stack, Kampf, KI
  game/          Spieltisch-UI: Drag & Drop, Entscheidungs-Dialoge, Animationen
  pages/         Seiten (Start, Commander, Decks, Spielen, News & Sets, Einstellungen)
  components/    Design-System und gemeinsame Komponenten (Kartenbild mit Zoom, Set-Symbole …)
  lib/           Scryfall-, EDHREC- und Forge-Clients, Deck-Import/Export, Links
  store/         Zustände (zustand); Kontodaten nur im Speicher, Einstellungen/Spielstände auf dem Gerät
  data/news.json Recherchierte News (Aktualisierung: /update-news, siehe unten)
```

- **Spielzustand** ist reines JSON und wird nach jeder Aktion in IndexedDB gespeichert. Alle Änderungen laufen über `applyAction` und `step`. Das ist auch die Grundlage für späteren Online-Multiplayer (siehe `to-do.md`).
- **Kartenregeln** kommen aus den Kartenskripten von [Forge](https://github.com/Card-Forge/forge). Die App lädt sie zur Laufzeit von GitHub und interpretiert sie. Was nicht automatisiert ist, lässt sich jederzeit von Hand erledigen (Karten ziehen, Marken, Lebenspunkte …).

## Daten aktualisieren

- **Karten, Sets, Bannliste, Preise, Beliebtheit:** live über Scryfall und EDHREC, nichts zu tun.
- **News:** `src/data/news.json` ist ein recherchierter Stand. In Claude Code aktualisiert `/update-news` (siehe `.claude/commands/update-news.md`) die Datei per Websuche. Das lässt sich auch als wöchentliche geplante Aufgabe einrichten.

## Quellen & Lizenzen

- Kartendaten und Bilder: [Scryfall](https://scryfall.com) (bitte deren [API-Richtlinien](https://scryfall.com/docs/api) beachten).
- Beliebtheit und Durchschnittsdecks: [EDHREC](https://edhrec.com).
- Kartenskripte: [Forge](https://github.com/Card-Forge/forge) (GPL-3.0). Sie werden zur Laufzeit geladen, nicht mitgeliefert.
- Command Zone ist inoffizieller Fan-Content gemäß der Fan Content Policy von Wizards of the Coast und wird von Wizards weder unterstützt noch gefördert. Teile der verwendeten Materialien sind Eigentum von Wizards of the Coast. © Wizards of the Coast LLC.

# Command Zone – To-do & offene Punkte

Was (noch) nicht geht, warum nicht und wie man es lösen könnte.
Stand: 10.12.2026

---

## 1. Braucht einen Server / externe Freigabe

### Moxfield-Anbindung (Deck-URL-Import, Decksuche, Account)
- **Problem:** Moxfield hat keine öffentliche API. Die internen Endpunkte (`api2.moxfield.com`) senden keine CORS-Header und sind hinter Cloudflare. Ein reiner Browser-Client (GitHub Pages) kommt da nicht ran.
- **Aktuell:** Import per Copy & Paste der Moxfield-Textliste (Export → „Copy for MTGO/Arena“ oder Plain Text). Links zu Moxfield laufen über eine Seitensuche.
- **Lösung:** kleiner Proxy, z. B. ein Cloudflare Worker (kostenlos), der `moxfield.com/decks/<id>` serverseitig abruft. **Vorher Moxfield um Erlaubnis fragen** – deren AGB verbieten Scraping ohne Zustimmung.
- Danach möglich: Deck-URL einfügen → Import; Moxfield-Decksuche (nach Commander, Bracket, Views/Likes); „Meine Moxfield-Decks“.

### Archidekt
- CORS ist nur für `localhost:3000` freigegeben. Gleiche Lösung wie oben (Proxy). Die Archidekt-API ist offiziell nutzbar.

### Scryfall-Account verbinden
- Scryfall bietet **keine** Account-/OAuth-API (nur Lesezugriff auf Karten). Nicht umsetzbar. Alternative: Export/Import als Text bzw. JSON-Backup (gibt es schon unter Einstellungen).

### EDHREC-Decklisten einzelner User-Decks
- `json.edhrec.com/pages/decks/<commander>[/<bracket|budget|thema>].json` liefert die Liste der echten Spieler-Decks mit Metadaten (Datum, Preis, Salz, Typ-Mix, Tags, Bracket). Die Kartenliste eines einzelnen Decks (`deckpreview`) ist für fremde Seiten gesperrt (403).
- **Aktuell:** Commander-Seite → „Echte Decks von Spielern“ (filterbar nach Bracket, Budget, Thema, Tags; sortierbar). Mit eingerichtetem Deck-Proxy (Cloudflare Worker in `worker/`, siehe `worker/README.md`) öffnet ein Klick das Deck in einem neuen Tab in der allgemeinen Deck-Ansicht (`/deck/edhrec/:hash`, Komponente `DeckView`: Bracket, Game Changer, Statistik, Probehand, In meine Decks, Drucken, Testspiel, Link zum Original); ohne Proxy öffnet sie sich auf EDHREC. Geteilte Decks (`/s/:id`) nutzen dieselbe Ansicht. Dazu Durchschnitts-Decks, Themen, Budget-Varianten und Precons.
- **Offen:** EDHREC um Erlaubnis für die Nutzung von `deckpreview` fragen. Salz pro Karte im Deck hervorheben (braucht die Salz-Werte der einzelnen Karten).

### Online-Multiplayer
- Braucht einen Echtzeit-Server für Lobby, Synchronisation und Anti-Cheat bei verdeckten Karten. Optionen:
  1. **PartyKit / Cloudflare Durable Objects:** Die Engine ist schon serialisierbar (`applyAction(state, action)`), der Server hält den State und schickt jedem Spieler nur seine Sicht (`CardView`). Empfohlen.
  2. **WebRTC P2P** (z. B. PeerJS) mit einem Host-Spieler. Kein eigener Server nötig, aber der Host sieht alles.
  3. **Claude-Artefakt mit `room`-Capability:** Echtzeit-Räume gibt es dort. Artefakte blockieren aber externe Bilder (CSP `img-src 'self' data: blob:`). Kartenbilder müssten über die Artefakt-Assets laufen – für alle Karten unrealistisch.
- Lobby, Invite-Link, Reconnect und Zuschauer-Modus müssen noch gebaut werden.

### Konten, Cloud-Sync & Teilen (Firebase) – Code fertig, Projekt muss angelegt werden
- Umgesetzt: Login (Google/E-Mail), Sync von Decks, Lieblingsdrucken, Favoriten, KI-Spielern und Einstellungen, Decks per Link teilen, Firebase-Hosting-Workflow, Sicherheitsregeln.
- **Offen:** Firebase-Projekt anlegen und Konfiguration eintragen → Anleitung in `FIREBASE.md`.
- Speichern nur noch mit Konto, kein rein lokaler Modus mehr. Alte anonyme Gerätedaten werden verworfen.
- Noch nicht in der Cloud: Spielstände und eigene Artworks (liegen auf dem Gerät, werden beim Abmelden gelöscht). Für Artworks bräuchte es Firebase Storage (Blaze-Tarif).
- Ideen: öffentliche Profilseiten, „Decks der Community“ beim Entdecken (Liste aus `shared/`), Likes/Views, Online-Multiplayer über Firestore-Echtzeit.

---

## 2. Automatisierung

### News & Sets automatisch aktualisieren
- **Sets:** kommen live von Scryfall (inkl. angekündigter Sets) und sind damit immer aktuell.
- **News, Bannliste, Game Changers:** stehen in `src/data/news.json`, weil Wizards keinen News-Feed mit CORS anbietet.
- Aktualisieren:
  - **manuell** in Claude Code: `/update-news` (recherchiert, aktualisiert die JSON, committet und pusht → GitHub Pages deployt neu);
  - **automatisch:** eine geplante Claude-Aufgabe (z. B. wöchentlich), die `/update-news` ausführt. Die kann ich einrichten, sag einfach Bescheid.
- Alternative: GitHub Action mit RSS-Parser (wenn ein Feed existiert) und einem Proxy für CORS.

### Commander-Update vom 14.12.2026
- Steht noch nicht in `news.json`. Nach dem Termin `/update-news` laufen lassen.

---

## 3. Spiel-Engine (Commander gegen KI)

- **Regelabdeckung:** Die Engine interpretiert die Forge-Kartenskripte (GPL-3.0, zur Laufzeit von GitHub geladen) im Browser. Häufige Effekte sind abgedeckt (Schaden, Ziehen, Zerstören, Exil, Token, Counter, Pump, Mana, Suchen usw.). **Nicht vollständig:** Ersatzeffekte, Layer-System (Abhängigkeiten), Kopiereffekte, komplexe Trigger-Bedingungen und einige Keyword-Mechaniken. Unbekannte Effekte fallen auf manuelle Steuerung zurück (Karte verschieben, Leben und Counter anpassen).
- **Volle Regeln:** Forge selbst (Java) headless auf einem Server laufen lassen und über WebSocket ansteuern. Ergibt 100 % Regelabdeckung, braucht aber einen Server (siehe Multiplayer).
- **KI:** heuristisch (Persönlichkeiten Aggro/Midrange/Control/Chaos, drei Schwierigkeitsgrade). Ausbaubar: Lookahead/MCTS, Bluffen, Politik im Multiplayer („greif den Führenden an“).
- **Stand der Tests:** 4-Spieler-KI-Partien mit echten EDHREC-Decks laufen stabil durch (18–39 Züge, 100 % der Karten haben Forge-Skripte). Rund 60 Effekt- und 30 Trigger-Typen sind automatisiert.
- **Noch nicht automatisiert** (wird im Log als „nicht automatisiert – bitte manuell“ markiert):
  - Effekte `ChangeText`, `DigMultiple`, `Earthbend`, „kommt ins Spiel → abwerfen“; Kopien von Kreatur-/Permanent-Zaubern (Token per Hand anlegen)
  - Ersatz- und Verhinderungseffekte außer „kommt getappt / mit Marken ins Spiel“ und Token-Verdopplung; Regenerieren, Ward und „wenn sie sterben würde“ werden nicht erzwungen
  - Nicht-Mana-Kosten bei Flashback/Kicker, Exert, „tappe X Kreaturen“; „gewählte/benannte Karte“ und Imprint
  - Kreaturtyp-Wahl beim Ins-Spiel-Kommen wählt automatisch den häufigsten Typ im Deck (fragt nicht nach)
  - Statische Effekte vereinfacht (kein vollständiges Layer-/Zeitstempel-System), Schutz nur vor Farben
- **KI-Schwächen:** erkennt keine Kombos (Kinnan-Combo-Deck gewinnt kaum), antwortet nur mit Counterspells und Instants am Zugende.
- **Performance:** Boards mit Hunderten Token brauchen 0,1–0,5 s pro Schritt (immer-Updates).

---

## 4. Deckbuilder / Druck

- Karten per Drag & Drop umsortieren oder zwischen Boards verschieben (Mainboard ↔ Maybeboard).
- PDF: Duplex-Rückseiten (Kartenrücken) und optionale „PROXY“-Markierung.
- Bracket-Schätzung: zählt Game Changers, Massen-Landzerstörung und Extra-Züge (Scryfall-Tagger) sowie 2-Karten-Combos (EDHREC, mit Community-Abstimmung). Grenzen: Combos aus EDHRECs Top 100 je Farbidentität, keine Erkennung von Tutor-Dichte, Absicht oder Turnier-Feinschliff. Commander Spellbook (vollständigere Combo-Datenbank) wäre ein Ausbau, war hier aus der Sandbox nicht erreichbar.
- Karten-Bibliothek: Listen von EDHREC (Top-Karten, Länder, Salz, Gebannt, Companions, Themen) werden im Browser gefiltert – Set- und Franchise-Filter greifen dort nicht.
- Franchise-Umwandlung: Promo-Set-Codes (`p…`) mancher Franchises fehlen noch in `src/lib/franchises.ts`.
- Precon-Boxbilder kommen von `cloudflare.edhrec.com`. Fallback ist die Commander-Art.
- Precon „Federation Fleet“: 2 Karten sind (noch) nicht auf Scryfall → Import mit 98/100.
- Set-Artwork wird automatisch gewählt – für einzelne Sets evtl. unpassend. Lösung: Override-Liste.
- „Für dich“: nutzt EDHREC-Daten. Neue oder sehr seltene Commander ohne EDHREC-Seite fließen nur über die Kartenliste ein. Ausbau: Claude-KI erklärt/verfeinert die Vorschläge (mit eigenem API-Key).

---

## 5. App / Plattform

- **Native Apps:** Die PWA ist installierbar (Android: „App installieren“, iOS: „Zum Home-Bildschirm“). Für Play Store bzw. App Store: Capacitor-Wrapper.
- **Claude-API im Browser:** mit echtem Key noch nicht getestet (hier kein Key vorhanden). Header (`anthropic-version: 2026-10-21`, Browser-Zugriff, Refusal-Fallback) sind nach Doku gesetzt.
- **Claude-Anbindung ohne eigenen API-Key:** geht im Browser nicht. Aktuell gibt es (a) den eigenen Anthropic-API-Key (lokal gespeichert, direkt an die API), (b) „In Claude öffnen“ mit vorausgefülltem Prompt, (c) einen lokalen Empfehlungs-Algorithmus ohne KI.
  Mit einem kleinen Backend (Worker) ginge es auch ohne Key, dann aber auf Kosten des Betreibers.
- **Standard-Branch:** Im Repo unter Settings → General → Default branch auf `main` stellen (über die API von hier aus nicht erlaubt).

## Secret-Lair-Franchises (Stand Dez. 2026)
- Secret-Lair-Crossover (Hatsune Miku, Fortnite, The Office …) liegen bei Scryfall alle im Set `sld` und werden über Sammlernummer-Bereiche in `src/lib/franchises.ts` (`sld`) zugeordnet. Neue Drops brauchen einen neuen Bereich (Release-Datum + Universes-Beyond-Sicherheitsmarke in den Scryfall-Daten helfen beim Abgrenzen).

## Set-Bilder
- Set-Kacheln zeigen das Karten-Artwork als Hintergrund (repräsentative Karte, Token-/Art-Series-/Promo-Sets nehmen das Bild ihres Haupt-Sets) und davor das Hauptprodukt (Display, sonst Bundle/Commander-Deck/Box). Die Set-Seite zeigt im Kopf das Hauptprodukt und darunter die Reihe „Produkte“.
- Produktbilder liegen selbst gehostet unter `public/set-products/<tcgplayerId>.webp` (freigestellt, Hauptprodukt 560 px, Rest 320 px), die Liste je Set in `src/data/setProducts.json` (lazy Chunk). Aktualisieren, z. B. nach neuen Sets:
  1. `curl -o SetList.json https://mtgjson.com/api/v5/SetList.json`
  2. `python3 scripts/set-products/select.py SetList.json products.json` (Auswahl: max. 12 Produkte je Set, ohne Cases, MTGO, Secret-Lair-Einzeldrops)
  3. `python3 scripts/set-products/fetch.py products.json public/set-products` (lädt nur fehlende Bilder; fehlende Bilder bei TCGplayer werden übersprungen)
  4. `python3 scripts/set-products/select.py SetList.json src/data/setProducts.json public/set-products` (nur Produkte mit Bild)


## Spieler-Decks: Views / Bewertungen
- EDHRECs Deck-Tabelle hat keine Views oder Likes. Archidekts Deck-Suche liefert `viewCount`, Kommentare, Primer und „theorycrafted“, erlaubt aber keine Browser-Anfragen von fremden Seiten (CORS). Für echte View-Sortierung in der App bräuchte es einen kleinen Proxy (z. B. Firebase Function). Bis dahin: Link „Meistgesehen auf Archidekt“ + Filter „Nur spielfertige“.

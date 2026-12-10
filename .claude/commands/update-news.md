---
description: Recherchiert aktuelle Magic-News, kommende Sets und Bannlisten-Änderungen und aktualisiert src/data/news.json
---

Aktualisiere die gebündelten News der App in `src/data/news.json`.

1. Lies die bestehende Datei und behalte ihr Format exakt bei (`updatedAt`, `news[]`, `upcoming[]`, `banlist{changes[], gameChangers[], gameChangersSource}`).
   Bilder: Jeder News-Eintrag sollte ein Bild bekommen. Hat er einen `setCode`, nimmt die App automatisch Set-Artwork. Sonst optional `card` (englischer Kartenname, der das Thema zeigt, z. B. der neue Commander). Einträge in `banlist.changes[]` bekommen optional `cards` (Liste der gebannten/entbannten Karten). Kartennamen müssen exakt Scryfall entsprechen – prüfe sie mit `https://api.scryfall.com/cards/named?exact=<Name>`.
2. Recherchiere mit der Websuche die Commander-relevanten Magic-News seit dem letzten `updatedAt` (neue Sets und Ankündigungen, Commander-Precons, Spoiler-Saisons, Bannlisten / Commander Brackets / Game Changers, Secret Lair, Universes Beyond, wichtige Regeländerungen, MTG Arena).
3. Nur verifizierte Fakten mit echter Quell-URL und Datum übernehmen – nichts erfinden. Titel und Zusammenfassungen auf Deutsch, Karten- und Setnamen auf Englisch. Setcodes klein geschrieben (Scryfall-Codes).
4. Neue Einträge oben einfügen, Liste nach Datum absteigend, maximal 40 Einträge behalten. `upcoming` aktualisieren (veröffentlichte Sets entfernen, neue Ankündigungen ergänzen). Bannliste/Game Changers prüfen und anpassen.
5. `updatedAt` auf das heutige Datum setzen, `npm test` und `npx tsc -b --noEmit` ausführen.
6. Änderungen committen ("Update news data (YYYY-MM-DD)") und pushen. Kurz berichten, was neu ist und was nicht verifiziert werden konnte.

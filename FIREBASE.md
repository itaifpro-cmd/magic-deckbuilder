# Firebase einrichten (ca. 10 Minuten)

Command Zone funktioniert ohne Firebase komplett lokal. Mit Firebase kommen dazu:

- Login (Google oder E-Mail)
- Synchronisation über alle Geräte: Decks, Lieblingsdrucke, Favoriten, KI-Spieler, Einstellungen
- Decks per Link teilen (`…/#/s/<id>`)
- Hosting unter `https://commandzone.web.app` (die alte Adresse `magic-deckbuilder-b4dfe.web.app` leitet dorthin um)

Kosten: Der Gratis-Tarif (Spark) reicht; keine Kreditkarte nötig.

---

## 1. Projekt anlegen
1. <https://console.firebase.google.com> öffnen → **Projekt hinzufügen** → Name z. B. `Command Zone`.
2. Google Analytics kann aus bleiben.

## 2. Web-App registrieren → Konfiguration
1. Projektübersicht → Symbol **`</>`** (Web) → App-Name `Command Zone` → **Firebase Hosting nicht** ankreuzen (macht GitHub für uns).
2. Es erscheint ein Block `const firebaseConfig = { apiKey: …, authDomain: …, projectId: …, … }`.
3. ✅ Erledigt – die Konfiguration steht in `src/firebase.config.ts`.

## 3. Login aktivieren
1. Menü **Build → Authentication → Jetzt starten**.
2. Reiter **Sign-in method**: **Google** aktivieren (Support-E-Mail wählen) und **E-Mail/Passwort** aktivieren.
3. Reiter **Einstellungen → Autorisierte Domains**: `commandzone.web.app` und `itaifpro-cmd.github.io` hinzufügen (damit der Login auf beiden Adressen funktioniert). `<projekt>.web.app` und `localhost` sind schon drin.

## 3b. Google-Login unter commandzone.web.app
Damit im Google-Anmeldefenster `commandzone.web.app` statt der Projekt-ID steht (`authDomain` in `src/firebase.config.ts`):
1. <https://console.cloud.google.com/apis/credentials?project=magic-deckbuilder-b4dfe> → unter **OAuth 2.0-Client-IDs** den Eintrag **„Web client (auto created by Google Service)“** öffnen.
2. **Autorisierte Weiterleitungs-URIs → URI hinzufügen**: `https://commandzone.web.app/__/auth/handler` → **Speichern**.
3. Optional: Firebase → Projekteinstellungen → **Öffentlicher Name** auf `Command Zone` setzen (erscheint im Anmeldefenster und in E-Mails zum Passwort-Zurücksetzen).

## 4. Datenbank anlegen
1. **Build → Firestore Database → Datenbank erstellen**.
2. Standort: `eur3 (Europe)` oder `europe-west3 (Frankfurt)`.
3. **Produktionsmodus** wählen. Die richtigen Regeln (`firestore.rules`) spielt das automatische Deployment ein. Wer nicht warten will: Reiter **Regeln** → Inhalt von `firestore.rules` aus dem Repo einfügen → **Veröffentlichen**.

## 5. Automatisches Deployment (GitHub → Firebase)
1. Firebase: Zahnrad → **Projekteinstellungen → Dienstkonten** → **Neuen privaten Schlüssel generieren** → eine JSON-Datei wird heruntergeladen.
   **Diese Datei ist geheim – nicht in den Chat kopieren, nicht committen.**
2. GitHub: Repo → **Settings → Secrets and variables → Actions**
   - Reiter **Secrets** → **New repository secret**: Name `FIREBASE_SERVICE_ACCOUNT`, Inhalt = kompletter Inhalt der JSON-Datei.
   - (Projekt-ID `magic-deckbuilder-b4dfe` ist bereits eingetragen – keine Variable nötig.)
3. Danach die JSON-Datei auf dem Rechner löschen.
4. Ab dem nächsten Merge nach `main` deployt der Workflow „Deploy to Firebase“ App + Sicherheitsregeln. Manuell starten: GitHub → **Actions → Deploy to Firebase → Run workflow**.

Falls der Workflow mit „Permission denied“ scheitert: <https://console.cloud.google.com/iam-admin/iam> (richtiges Projekt wählen) → beim Konto `firebase-adminsdk-…` auf den Stift → Rolle **Firebase Admin** hinzufügen → erneut ausführen.

---

## Wie die Daten liegen
| Pfad | Inhalt | Wer darf |
|---|---|---|
| `users/{uid}` | Name, Foto | lesen: alle · schreiben: du |
| `users/{uid}/decks/{id}` | ein Deck (JSON) | nur du |
| `users/{uid}/meta/prefs` | Lieblingsdrucke, Favoriten, KI-Spieler, Einstellungen | nur du |
| `shared/{id}` | Schnappschuss eines geteilten Decks | lesen: alle · schreiben: Besitzer |

Spielstände bleiben auf dem Gerät. Ohne Login bleibt alles wie bisher lokal; beim ersten Login werden die lokalen Daten mit dem Konto zusammengeführt (nichts geht verloren).

# Deck-Proxy (Cloudflare Worker)

Liest die Kartenliste einzelner Spieler-Decks von EDHREC (`edhrec.com/api/deckpreview/<hash>`), die
fremde Seiten nicht direkt abrufen dürfen, und gibt sie an die App weiter. Jedes Deck wird einen Tag
lang bei Cloudflare zwischengespeichert. Antworten gibt es nur für die Seiten in `ALLOWED_ORIGINS`
(`wrangler.toml`).

```
GET /edhrec/deck/<hash>  →  { hash, header, commanders, cards: { Creature: [[Name, Anzahl], …], … }, sourceUrl? }
```

## Einrichten (einmalig)

1. Kostenloses Konto auf <https://dash.cloudflare.com> anlegen.
2. **API-Token:** Profil → API Tokens → „Create Token“ → Vorlage „Edit Cloudflare Workers“.
3. **Account-ID:** Dashboard → Workers & Pages, rechte Spalte.
4. Im GitHub-Repo unter Settings → Secrets and variables → Actions:
   - Secrets `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID` anlegen.
   - Workflow „Deploy deck proxy“ einmal von Hand starten (Actions → Run workflow).
   - Die Worker-Adresse aus dem Log (`https://commandzone-decks.<name>.workers.dev`) als
     **Variable** `VITE_DECK_PROXY_URL` anlegen (oder in `src/proxy.config.ts` eintragen).
5. Beim nächsten Deploy der App öffnen sich Spieler-Decks direkt in der App.

Lokal: `npx wrangler dev` in diesem Ordner, dann die App mit
`VITE_DECK_PROXY_URL=http://localhost:8787 npm run dev` starten.

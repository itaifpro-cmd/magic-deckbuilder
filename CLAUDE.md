# Command Zone – notes for Claude

## Changelog (required)

Every change users can notice – a new feature, a changed behaviour, a fixed bug they ran into – gets an
entry in `src/data/changelog.ts`, in the same commit as the change:

- Add it at the top of `CHANGELOG` (newest first) with a new `id` (`YYYY-MM-DD`, plus a letter `a`, `b`, …
  for further releases on the same day; ids must sort in release order) and today's `date`.
- Several changes shipped together go into one entry: a short title, a few plain sentences.
- Write in German, for players, not developers: what they can do now or what works differently. No file
  names, no internals.
- Pure refactors, tests and build changes need no entry.

After an update the app shows unseen entries once ("Neu in Command Zone"); all of them are under
Einstellungen → Neuigkeiten der App (`/changelog`).

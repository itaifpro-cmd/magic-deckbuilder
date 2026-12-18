/**
 * What's new in the app, newest first. The newest entries are shown once after an update
 * ("Neu in Command Zone"); all of them under Einstellungen → Neuigkeiten der App.
 *
 * Every change people notice gets an entry here (see CLAUDE.md): a new `id` (date plus a letter
 * for several releases on one day), a short title and a few plain sentences, written for players.
 */
export interface ChangelogEntry {
  /** unique and sortable: YYYY-MM-DD, a letter for a second release on the same day */
  id: string
  /** shown as the date */
  date: string
  title: string
  items: string[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-12-18f',
    date: '2026-12-18',
    title: 'Kein verschwindendes Spielfeld mehr',
    items: [
      'Nach „Rückgängig“, einer Änderung von Hand oder einer kurz unterbrochenen Verbindung baut Forge das Spielfeld neu auf. Bisher war es dabei kurz leer und füllte sich Stück für Stück, und alte Effekte wurden noch einmal angezeigt.',
      'Jetzt bleibt das bisherige Spielfeld stehen, bis das neue fertig ist, und es wird nichts erneut abgespielt.',
    ],
  },
  {
    id: '2026-12-18e',
    date: '2026-12-18',
    title: 'Ruhige Stopp-Taste',
    items: ['Während du automatisch passt, springt die Taste nicht mehr zwischen „Stopp“ und anderen Anzeigen hin und her. Eine Frage erscheint nur, wenn du wirklich etwas entscheiden musst.'],
  },
  {
    id: '2026-12-18d',
    date: '2026-12-18',
    title: 'Aufgeräumtes Schlachtfeld',
    items: [
      'Bleibende Karten liegen in der Mitte des Schlachtfelds, neue Karten kommen daneben dazu.',
      'Drei Reihen: Kreaturen, dann Artefakte, Verzauberungen und Co., ganz unten die Länder. Bei den Gegnern ist es gespiegelt.',
      'Passt nicht alles hin, werden die Karten etwas kleiner. Auf dem quer gehaltenen Handy liegen Artefakte und Länder als zwei Gruppen nebeneinander.',
      'Die Erklärungen an der großen Taste („Ziehe ein Land aufs Schlachtfeld“ und Ähnliches) sind weg.',
    ],
  },
  {
    id: '2026-12-18c',
    date: '2026-12-18',
    title: 'Neuigkeiten und ruhigeres Spielfeld',
    items: [
      'Nach einem Update zeigt die App einmal, was neu ist. Alle Neuigkeiten stehen unter Einstellungen → Neuigkeiten der App.',
      'Gibt es nur zwei Möglichkeiten (z. B. „Zum Kampf“ und „Zug beenden“), stehen beide als Tasten nebeneinander – ohne Pfeilmenü.',
      'Deine Hand bleibt immer in der Mitte.',
      '„Bis zu meinem Zug“ hält in der Endphase des Spielers vor dir an, wenn du noch etwas spielen kannst.',
    ],
  },
  {
    id: '2026-12-18b',
    date: '2026-12-18',
    title: 'Passen, das mitdenkt',
    items: [
      '„Bis Zugende“ und „Bis zu meinem Zug“ stoppen, sobald dich etwas betrifft: ein Angriff, ein Zauber auf dich oder deine Karten, ein Boardwipe.',
      'Während du passt, bleibt die Taste auf „Stopp“.',
      'Neue Einstellung „Jede Phase selbst durchgehen“: Nichts wird für dich gepasst.',
      'Forge-Partien: Die Kampfphase wird nicht mehr übersprungen, und ein doppelter Klick auf OK wird nicht mehr als „Nicht angreifen“ gewertet.',
    ],
  },
  {
    id: '2026-12-18a',
    date: '2026-12-18',
    title: 'Angreifen per Ziehen',
    items: [
      'Beim Angreifen und Blocken ist der Hinweis oben weg – er erscheint nur noch, wenn etwas nicht geht.',
      'Eine angreifende Kreatur lässt sich auf einen anderen Gegner ziehen und greift dann dort an.',
      'Der Wechsel in die Kampfphase passiert nur noch, wenn du ihn selbst auslöst.',
    ],
  },
  {
    id: '2026-12-17',
    date: '2026-12-17',
    title: 'Spielsteine mit Fähigkeiten',
    items: ['Schätze und andere Spielsteine behalten ihre Fähigkeiten, auch in Forge-Partien. Selbst erstellte Spielsteine können fliegen.'],
  },
  {
    id: '2026-12-16',
    date: '2026-12-16',
    title: 'Forge als Regel-Engine',
    items: [
      'Partien können mit Forge laufen: vollständiges Regelwerk und Forges KI, über den Forge-Server.',
      'Animationen, Ziehen auf Ziele, Reihenfolge von Auslösern und automatisches Bezahlen auch in Forge-Partien.',
      'Rückgängig, manueller Modus und Weiterspielen nach dem Neuladen.',
    ],
  },
]

/** the newest entry's id */
export const LATEST_CHANGELOG_ID = CHANGELOG[0].id

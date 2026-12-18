/**
 * "Neu in Command Zone": shown once after an update with the entries the player has not seen yet
 * (on the very first start: the newest one). Remembered on the device.
 */
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { CHANGELOG, LATEST_CHANGELOG_ID } from '@/data/changelog'
import { ChangelogList } from './ChangelogList'

const KEY = 'mf-changelog-seen'
/** at most this many releases at once – the rest is on the changelog page */
const MAX = 3

function unseen() {
  let seen: string | null = null
  try {
    seen = localStorage.getItem(KEY)
  } catch {
    return []
  }
  if (seen === LATEST_CHANGELOG_ID) return []
  const fresh = seen ? CHANGELOG.filter((e) => e.id > seen) : CHANGELOG.slice(0, 1)
  return fresh.slice(0, MAX)
}

export function markChangelogSeen() {
  try {
    localStorage.setItem(KEY, LATEST_CHANGELOG_ID)
  } catch {
    /* private mode: shown again next time */
  }
}

export function WhatsNew() {
  const [entries, setEntries] = useState(unseen)
  const nav = useNavigate()
  const close = () => {
    markChangelogSeen()
    setEntries([])
  }
  return (
    <Sheet
      open={entries.length > 0}
      onClose={close}
      side="center"
      title="Neu in Command Zone"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              close()
              nav('/changelog')
            }}
          >
            Alle Neuigkeiten
          </Button>
          <Button variant="primary" onClick={close}>
            Verstanden
          </Button>
        </div>
      }
    >
      <ChangelogList entries={entries} />
    </Sheet>
  )
}

import { beforeEach, describe, expect, it } from 'vitest'
import { useUi } from './ui'

describe('openCard with a shown favourite print', () => {
  beforeEach(() => useUi.setState({ cardDetail: null, shownPrint: null }))

  it('opens the print that was on screen', () => {
    useUi.getState().noteShownPrint('Sol Ring', 'fav-id')
    useUi.getState().openCard({ name: 'Sol Ring', id: 'default-id' })
    expect(useUi.getState().cardDetail).toEqual({ name: 'Sol Ring', id: 'fav-id' })
    expect(useUi.getState().shownPrint).toBeNull()
  })

  it('ignores the note for another card or later clicks', () => {
    useUi.getState().noteShownPrint('Sol Ring', 'fav-id')
    useUi.getState().openCard({ name: 'Arcane Signet', id: 'x' })
    expect(useUi.getState().cardDetail).toEqual({ name: 'Arcane Signet', id: 'x' })
    useUi.setState({ shownPrint: { name: 'Sol Ring', id: 'fav-id', at: Date.now() - 5000 } })
    useUi.getState().openCard({ name: 'Sol Ring', id: 'default-id' })
    expect(useUi.getState().cardDetail).toEqual({ name: 'Sol Ring', id: 'default-id' })
  })
})

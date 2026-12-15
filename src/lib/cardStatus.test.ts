import { describe, expect, it } from 'vitest'
import { cardStatusOf, useCardStatus } from './cardStatus'

describe('cardStatusOf', () => {
  it('uses the snapshot flags of a deck card while the live lists are not loaded', () => {
    useCardStatus.setState({ live: false, gc: new Set(), banned: new Set() })
    expect(cardStatusOf('Griselbrand', undefined, { legal: 'banned' })).toBe('banned')
    expect(cardStatusOf('Consecrated Sphinx', undefined, { gameChanger: true })).toBe('gc')
  })

  it('lets the live lists win over stale snapshot flags (unbans, Game Changer removals)', () => {
    useCardStatus.setState({ live: true, gc: new Set(['griselbrand']), banned: new Set(['mana crypt']) })
    // stored as banned before the December 2026 unban – now a Game Changer
    expect(cardStatusOf('Griselbrand', undefined, { legal: 'banned', gameChanger: false })).toBe('gc')
    // stored as Game Changer before it was removed from the list
    expect(cardStatusOf('Consecrated Sphinx', undefined, { legal: 'legal', gameChanger: true })).toBeNull()
    expect(cardStatusOf('Mana Crypt', undefined, { legal: 'legal' })).toBe('banned')
  })
})

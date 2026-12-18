import { describe, expect, it } from 'vitest'
import { edit, find, newGame, place } from './testkit'
import { threatTo } from './threat'

describe('threatTo', () => {
  const base = () => {
    let s = newGame({ p1: { Forest: 20, 'Colossal Dreadmaw': 1 }, p2: { Island: 20, 'Colossal Dreadmaw': 1 } })
    s = place(s, 'p1', 'Colossal Dreadmaw', 'battlefield')
    s = place(s, 'p2', 'Colossal Dreadmaw', 'battlefield')
    return s
  }

  it('is quiet when nothing concerns the player', () => {
    expect(threatTo(base(), 'p1')).toBeNull()
  })

  it('sees an attack on the player', () => {
    const s0 = base()
    const atk = find(s0, 'p2', 'Colossal Dreadmaw', 'battlefield')
    const s = edit(s0, (d) => {
      d.combat = { attackers: [{ cardId: atk, target: { kind: 'player', id: 'p1' } }], blockers: [], blocksDeclared: [] }
    })
    expect(threatTo(s, 'p1')).toMatch(/greift dich an/)
    expect(threatTo(s, 'p2')).toBeNull()
  })

  it('sees an opponent targeting the player’s card, and a board wipe', () => {
    const s0 = base()
    const mine = find(s0, 'p1', 'Colossal Dreadmaw', 'battlefield')
    const theirs = find(s0, 'p2', 'Colossal Dreadmaw', 'battlefield')
    const aimed = edit(s0, (d) => {
      d.stack.push({ id: 'x1', kind: 'ability', sourceId: theirs, controller: 'p2', targets: [{ kind: 'card', id: mine }], description: 'Tap target creature.' })
    })
    expect(threatTo(aimed, 'p1')).toMatch(/zielt auf dich/)
    const wipe = edit(s0, (d) => {
      d.stack.push({ id: 'x2', kind: 'ability', sourceId: theirs, controller: 'p2', targets: [], description: 'Destroy all creatures. They can’t be regenerated.' })
    })
    expect(threatTo(wipe, 'p1')).toMatch(/treffen/)
    // the player's own spells never stop them
    const own = edit(s0, (d) => {
      d.stack.push({ id: 'x3', kind: 'ability', sourceId: mine, controller: 'p1', targets: [], description: 'Destroy all creatures.' })
    })
    expect(threatTo(own, 'p1')).toBeNull()
  })
})

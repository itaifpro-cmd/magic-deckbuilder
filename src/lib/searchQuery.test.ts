import { describe, expect, it } from 'vitest'
import { fullTextQuery } from './searchQuery'

describe('fullTextQuery – Suchen in', () => {
  it('searches name, rules text, type and keywords by default', () => {
    expect(fullTextQuery('elf')).toBe('("elf" or o:"elf" or t:"elf" or kw:"elf")')
  })
  it('only the name', () => {
    expect(fullTextQuery('sol ring', ['name'])).toBe('(("sol" "ring") or "sol ring")')
  })
  it('a mix of fields, including artist', () => {
    expect(fullTextQuery('avon', ['type', 'artist'])).toBe('(t:"avon" or a:"avon")')
  })
  it('keeps Scryfall syntax as is', () => {
    expect(fullTextQuery('o:draw t:elf', ['name'])).toBe('o:draw t:elf')
  })
})

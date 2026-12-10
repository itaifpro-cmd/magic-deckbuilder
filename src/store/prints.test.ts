import { describe, expect, it } from 'vitest'
import { favImageLike } from './prints'

const fav = {
  id: 'abc',
  image: 'https://cards.scryfall.io/normal/front/a/b/abc.jpg?1700000000',
  art: 'https://cards.scryfall.io/art_crop/front/a/b/abc.jpg?1700000000',
  backImage: 'https://cards.scryfall.io/normal/back/a/b/abc.jpg?1700000000',
}

describe('favImageLike', () => {
  it('keeps the size of the replaced image', () => {
    expect(favImageLike(fav, 'https://cards.scryfall.io/small/front/x/y/xyz.jpg')).toBe('https://cards.scryfall.io/small/front/a/b/abc.jpg?1700000000')
    expect(favImageLike(fav, 'https://cards.scryfall.io/large/front/x/y/xyz.jpg')).toBe('https://cards.scryfall.io/large/front/a/b/abc.jpg?1700000000')
    expect(favImageLike(fav, 'https://cards.scryfall.io/normal/front/x/y/xyz.jpg')).toBe(fav.image)
  })
  it('uses the art crop for art crops and png for png', () => {
    expect(favImageLike(fav, 'https://cards.scryfall.io/art_crop/front/x/y/xyz.jpg')).toBe(fav.art)
    expect(favImageLike(fav, 'https://cards.scryfall.io/png/front/x/y/xyz.png')).toBe('https://cards.scryfall.io/png/front/a/b/abc.png?1700000000')
  })
  it('handles back faces and unknown sources', () => {
    expect(favImageLike(fav, 'https://cards.scryfall.io/large/back/x/y/xyz.jpg', true)).toBe('https://cards.scryfall.io/large/back/a/b/abc.jpg?1700000000')
    expect(favImageLike(fav, 'https://example.com/card.jpg')).toBe(fav.image)
    expect(favImageLike(fav, undefined)).toBe(fav.image)
  })
})

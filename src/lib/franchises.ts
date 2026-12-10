/**
 * Franchises = groups of sets that belong together: Universes Beyond properties (Avatar, Final Fantasy, …)
 * and Magic's own planes (Ravnica, Innistrad, …). Used for the franchise filter, the set overview
 * and the "convert deck to franchise" feature.
 *
 * Set codes are Scryfall codes. Child sets (commander decks, tokens, promos) are matched via
 * `parent_set_code` too, see `franchiseForSet`.
 */
export interface Franchise {
  id: string
  name: string
  kind: 'universes-beyond' | 'plane'
  /** main set codes (lowercase) */
  sets: string[]
  /** set code whose icon represents the franchise */
  icon: string
}

export const FRANCHISES: Franchise[] = [
  // ---- Universes Beyond
  { id: 'avatar', name: 'Avatar: The Last Airbender', kind: 'universes-beyond', sets: ['tla', 'tle'], icon: 'tla' },
  { id: 'final-fantasy', name: 'Final Fantasy', kind: 'universes-beyond', sets: ['fin', 'fic', 'fca'], icon: 'fin' },
  { id: 'middle-earth', name: 'Herr der Ringe & Der Hobbit', kind: 'universes-beyond', sets: ['ltr', 'ltc', 'hob', 'hoc'], icon: 'ltr' },
  { id: 'marvel', name: 'Marvel', kind: 'universes-beyond', sets: ['spm', 'spe', 'msh', 'msc', 'mdd', 'mdc'], icon: 'spm' },
  { id: 'star-trek', name: 'Star Trek', kind: 'universes-beyond', sets: ['trk', 'trc'], icon: 'trk' },
  { id: 'tmnt', name: 'Teenage Mutant Ninja Turtles', kind: 'universes-beyond', sets: ['tmt', 'tmc'], icon: 'tmt' },
  { id: 'warhammer-40k', name: 'Warhammer 40,000', kind: 'universes-beyond', sets: ['40k'], icon: '40k' },
  { id: 'doctor-who', name: 'Doctor Who', kind: 'universes-beyond', sets: ['who'], icon: 'who' },
  { id: 'fallout', name: 'Fallout', kind: 'universes-beyond', sets: ['pip'], icon: 'pip' },
  { id: 'assassins-creed', name: "Assassin's Creed", kind: 'universes-beyond', sets: ['acr'], icon: 'acr' },
  { id: 'transformers', name: 'Transformers', kind: 'universes-beyond', sets: ['bot'], icon: 'bot' },
  { id: 'jurassic-world', name: 'Jurassic World', kind: 'universes-beyond', sets: ['rex'], icon: 'rex' },
  { id: 'dnd', name: 'Dungeons & Dragons', kind: 'universes-beyond', sets: ['afr', 'afc', 'clb'], icon: 'afr' },
  // ---- Magic planes
  { id: 'ravnica', name: 'Ravnica', kind: 'plane', sets: ['rav', 'gpt', 'dis', 'rtr', 'gtc', 'dgm', 'grn', 'rna', 'war', 'gk1', 'gk2', 'mkm', 'mkc', 'clu', 'rvr'], icon: 'rna' },
  { id: 'innistrad', name: 'Innistrad', kind: 'plane', sets: ['isd', 'dka', 'avr', 'soi', 'emn', 'mid', 'mic', 'vow', 'voc', 'dbl', 'inr'], icon: 'mid' },
  { id: 'dominaria', name: 'Dominaria', kind: 'plane', sets: ['dom', 'dmu', 'dmc', 'dmr', 'tsp', 'tsb', 'plc', 'fut', 'tsr', 'inv', 'pls', 'apc', 'ody', 'tor', 'jud', 'ons', 'lgn', 'scg', 'csp'], icon: 'dmu' },
  { id: 'zendikar', name: 'Zendikar', kind: 'plane', sets: ['zen', 'wwk', 'roe', 'bfz', 'ogw', 'znr', 'znc'], icon: 'znr' },
  { id: 'kamigawa', name: 'Kamigawa', kind: 'plane', sets: ['chk', 'bok', 'sok', 'neo', 'nec'], icon: 'neo' },
  { id: 'eldraine', name: 'Eldraine', kind: 'plane', sets: ['eld', 'woe', 'woc'], icon: 'woe' },
  { id: 'theros', name: 'Theros', kind: 'plane', sets: ['ths', 'bng', 'jou', 'thb'], icon: 'thb' },
  { id: 'ixalan', name: 'Ixalan', kind: 'plane', sets: ['xln', 'rix', 'lci', 'lcc'], icon: 'lci' },
  { id: 'tarkir', name: 'Tarkir', kind: 'plane', sets: ['ktk', 'frf', 'dtk', 'tdm', 'tdc'], icon: 'tdm' },
  { id: 'kaladesh', name: 'Kaladesh & Avishkar', kind: 'plane', sets: ['kld', 'aer', 'dft', 'drc'], icon: 'kld' },
  { id: 'amonkhet', name: 'Amonkhet', kind: 'plane', sets: ['akh', 'hou'], icon: 'akh' },
  { id: 'strixhaven', name: 'Strixhaven (Arcavios)', kind: 'plane', sets: ['stx', 'sos', 'soc'], icon: 'stx' },
  { id: 'kaldheim', name: 'Kaldheim', kind: 'plane', sets: ['khm', 'khc'], icon: 'khm' },
  { id: 'new-capenna', name: 'New Capenna', kind: 'plane', sets: ['snc', 'ncc'], icon: 'snc' },
  { id: 'mirrodin', name: 'Mirrodin & New Phyrexia', kind: 'plane', sets: ['mrd', 'dst', '5dn', 'som', 'mbs', 'nph', 'one', 'onc'], icon: 'one' },
  { id: 'lorwyn', name: 'Lorwyn & Shadowmoor', kind: 'plane', sets: ['lrw', 'mor', 'shm', 'eve', 'ecl', 'ecc'], icon: 'ecl' },
  { id: 'thunder-junction', name: 'Thunder Junction', kind: 'plane', sets: ['otj', 'otc', 'big'], icon: 'otj' },
  { id: 'duskmourn', name: 'Duskmourn', kind: 'plane', sets: ['dsk', 'dsc'], icon: 'dsk' },
  { id: 'bloomburrow', name: 'Bloomburrow', kind: 'plane', sets: ['blb', 'blc'], icon: 'blb' },
  { id: 'edge-of-eternities', name: 'Edge of Eternities', kind: 'plane', sets: ['eoe', 'eoc'], icon: 'eoe' },
  { id: 'alara', name: 'Alara', kind: 'plane', sets: ['ala', 'con', 'arb'], icon: 'ala' },
  { id: 'ikoria', name: 'Ikoria', kind: 'plane', sets: ['iko'], icon: 'iko' },
  { id: 'phyrexia-machines', name: 'March of the Machine', kind: 'plane', sets: ['mom', 'moc', 'mat'], icon: 'mom' },
  { id: 'brothers-war', name: "The Brothers' War", kind: 'plane', sets: ['bro', 'brc'], icon: 'bro' },
]

const bySet = new Map<string, Franchise>()
for (const f of FRANCHISES) for (const s of f.sets) bySet.set(s, f)

/** Franchise of a set (pass the parent code as second argument for child sets). */
export function franchiseForSet(code: string, parentCode?: string): Franchise | undefined {
  return bySet.get(code.toLowerCase()) ?? (parentCode ? bySet.get(parentCode.toLowerCase()) : undefined)
}

export function getFranchise(id: string): Franchise | undefined {
  return FRANCHISES.find((f) => f.id === id)
}

/** Scryfall search fragment matching all sets of a franchise, e.g. "(e:tla or e:tle)". */
export function franchiseQuery(f: Franchise): string {
  return `(${f.sets.map((s) => `e:${s}`).join(' or ')})`
}

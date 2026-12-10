/**
 * Franchises = groups of sets that belong together: Universes Beyond properties (Avatar, Final Fantasy, …)
 * and Magic's own planes (Ravnica, Innistrad, …). Used for the franchise filter, the set overview
 * and the "convert deck to franchise" feature.
 *
 * Set codes are Scryfall codes. Child sets (commander decks, tokens, promos) are matched via
 * `parent_set_code` too, see `franchiseForSet`.
 *
 * Secret Lair crossovers (Hatsune Miku, Fortnite, The Office …) all live in the one Scryfall set
 * "sld". They are told apart by collector-number ranges (`sld`), taken from Scryfall's card data
 * (drop release date + Universes Beyond security stamp). New drops need a new range here.
 */
export interface Franchise {
  id: string
  name: string
  kind: 'universes-beyond' | 'plane'
  /** main set codes (lowercase) */
  sets: string[]
  /** set code whose icon represents the franchise */
  icon: string
  /** Secret Lair ("sld") collector-number ranges that belong to this franchise */
  sld?: [number, number][]
}

/** Franchises that only exist as Secret Lair drops have no own sets. */
export const isSecretLairOnly = (f: Franchise) => !f.sets.length && !!f.sld?.length

export const FRANCHISES: Franchise[] = [
  // ---- Universes Beyond
  { id: 'avatar', name: 'Avatar: The Last Airbender', kind: 'universes-beyond', sets: ['tla', 'tle'], icon: 'tla' },
  { id: 'final-fantasy', name: 'Final Fantasy', kind: 'universes-beyond', sets: ['fin', 'fic', 'fca'], icon: 'fin', sld: [[909, 909], [1858, 1872], [7001, 7008]] },
  { id: 'middle-earth', name: 'Herr der Ringe & Der Hobbit', kind: 'universes-beyond', sets: ['ltr', 'ltc', 'hob', 'hoc'], icon: 'ltr', sld: [[734, 734], [1293, 1296]] },
  { id: 'marvel', name: 'Marvel', kind: 'universes-beyond', sets: ['spm', 'spe', 'msh', 'msc', 'mdd', 'mdc', 'mar'], icon: 'spm', sld: [[863, 870], [908, 908], [1726, 1757], [2589, 2599], [2617, 2626], [7127, 7129]] },
  { id: 'star-trek', name: 'Star Trek', kind: 'universes-beyond', sets: ['trk', 'trc'], icon: 'trk', sld: [[2729, 2758]] },
  { id: 'tmnt', name: 'Teenage Mutant Ninja Turtles', kind: 'universes-beyond', sets: ['tmt', 'tmc'], icon: 'tmt', sld: [[2354, 2381]] },
  { id: 'warhammer-40k', name: 'Warhammer', kind: 'universes-beyond', sets: ['40k'], icon: '40k', sld: [[1025, 1040]] },
  { id: 'doctor-who', name: 'Doctor Who', kind: 'universes-beyond', sets: ['who'], icon: 'who', sld: [[803, 803], [1372, 1381], [1580, 1584]] },
  { id: 'fallout', name: 'Fallout', kind: 'universes-beyond', sets: ['pip'], icon: 'pip', sld: [[790, 790], [795, 796], [1483, 1486], [1532, 1536], [1632, 1638], [2447, 2467]] },
  { id: 'assassins-creed', name: "Assassin's Creed", kind: 'universes-beyond', sets: ['acr'], icon: 'acr', sld: [[1557, 1561]] },
  { id: 'transformers', name: 'Transformers', kind: 'universes-beyond', sets: ['bot'], icon: 'bot', sld: [[710, 710], [1079, 1092]] },
  { id: 'jurassic-world', name: 'Jurassic World', kind: 'universes-beyond', sets: ['rex'], icon: 'rex', sld: [[740, 741], [1389, 1398]] },
  { id: 'dnd', name: 'Dungeons & Dragons', kind: 'universes-beyond', sets: ['afr', 'afc', 'clb'], icon: 'afr', sld: [[728, 728], [1237, 1242], [2483, 2513]] },
  // ---- Secret Lair crossovers (only "sld" collector-number ranges)
  { id: 'hatsune-miku', name: 'Hatsune Miku', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[804, 808], [1585, 1607], [2429, 2445]] },
  { id: 'fortnite', name: 'Fortnite', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[441, 452], [676, 677]] },
  { id: 'the-office', name: 'The Office', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2165, 2170]] },
  { id: 'sonic', name: 'Sonic the Hedgehog', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2081, 2101], [7030, 7037]] },
  { id: 'spongebob', name: 'SpongeBob Schwammkopf', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[1926, 1943]] },
  { id: 'the-last-of-us', name: 'The Last of Us', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2197, 2230], [7049, 7055]] },
  { id: 'monster-hunter', name: 'Monster Hunter', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2236, 2254]] },
  { id: 'stranger-things', name: 'Stranger Things', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[340, 348]] },
  { id: 'walking-dead', name: 'The Walking Dead', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[143, 153]] },
  { id: 'street-fighter', name: 'Street Fighter', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[428, 435], [675, 675]] },
  { id: 'arcane', name: 'Arcane (League of Legends)', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[477, 488], [696, 697]] },
  { id: 'tomb-raider', name: 'Tomb Raider', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[792, 792], [1501, 1507]] },
  { id: 'princess-bride', name: 'Die Braut des Prinzen', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[1444, 1452]] },
  { id: 'monty-python', name: 'Monty Python', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[825, 826], [1672, 1681]] },
  { id: 'ghostbusters', name: 'Ghostbusters', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[871, 872], [1768, 1777]] },
  { id: 'evil-dead', name: 'Evil Dead', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[736, 736], [1352, 1357]] },
  { id: 'chucky', name: 'Chucky', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[880, 880], [1807, 1811]] },
  { id: 'my-little-pony', name: 'My Little Pony', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[798, 798], [1537, 1540]] },
  { id: 'jaws', name: 'Der weiße Hai', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2175, 2180]] },
  { id: 'iron-maiden', name: 'Iron Maiden', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2181, 2192]] },
  { id: 'masters-of-the-universe', name: 'He-Man & She-Ra', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2768, 2794]] },
  { id: 'stardew-valley', name: 'Stardew Valley', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2801, 2820]] },
  { id: 'labyrinth', name: 'Die Reise ins Labyrinth', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2826, 2851]] },
  { id: 'dune', name: 'Dune', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2912, 2931], [7210, 7213]] },
  { id: 'garfield', name: 'Garfield', kind: 'universes-beyond', sets: [], icon: 'sld', sld: [[2663, 2677]] },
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

/** Franchise of a Secret Lair card by its collector number ("1585", "1594★" …). */
export function franchiseForSecretLair(collector: string | undefined): Franchise | undefined {
  const n = parseInt(collector ?? '', 10)
  if (Number.isNaN(n)) return undefined
  return FRANCHISES.find((f) => f.sld?.some(([lo, hi]) => n >= lo && n <= hi))
}

/**
 * Franchise of a set (pass the parent code as second argument for child sets). For Secret Lair
 * cards pass the collector number as third argument.
 */
export function franchiseForSet(code: string, parentCode?: string, collector?: string): Franchise | undefined {
  const c = code.toLowerCase()
  if (c === 'sld') return franchiseForSecretLair(collector)
  return bySet.get(c) ?? (parentCode ? bySet.get(parentCode.toLowerCase()) : undefined)
}

export function getFranchise(id: string): Franchise | undefined {
  return FRANCHISES.find((f) => f.id === id)
}

/** Scryfall search fragment matching all sets of a franchise, e.g. "(e:tla or e:tle or (e:sld cn>=1 cn<=5))". */
export function franchiseQuery(f: Franchise): string {
  const parts = [...f.sets.map((s) => `e:${s}`), ...(f.sld ?? []).map(([lo, hi]) => (lo === hi ? `(e:sld cn:${lo})` : `(e:sld cn>=${lo} cn<=${hi})`))]
  return `(${parts.join(' or ')})`
}

/** Short description of what a franchise covers, e.g. "3 Sets + Secret Lair". */
export function franchiseScope(f: Franchise): string {
  if (!f.sets.length) return 'Secret Lair'
  return `${f.sets.length} ${f.sets.length === 1 ? 'Set' : 'Sets'}${f.sld?.length ? ' + SL' : ''}`
}

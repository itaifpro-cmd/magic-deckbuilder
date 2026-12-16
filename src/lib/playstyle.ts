/**
 * Spielstil eines Decks – für Einsteiger: Wie spielt sich das Deck (Aggro, Midrange, Kontrolle,
 * Ramp, Combo) und worum dreht es sich (+1/+1-Marken, Spielmarken, Friedhof …)?
 *
 * Gelesen wird nur aus den Kartentexten (Scryfall oracle_text, Typzeile, Manawert). Der Commander
 * zählt mehrfach, weil er das Thema eines Commander-Decks meistens vorgibt. Das Ergebnis ist eine
 * Schätzung und wird in der Oberfläche auch so genannt.
 */
import type { ScryfallCard } from './scryfall'

// ------------------------------------------------------------------ input

export interface PlaystyleCard {
  /** Scryfall print id (damit die Oberfläche die Karte im Deck zeigen kann) */
  id: string
  name: string
  qty: number
  commander?: boolean
  typeLine: string
  cmc: number
  /** alle Regeltexte (bei doppelseitigen Karten beide Seiten), klein geschrieben */
  text: string
  keywords: string[]
  power?: number
}

export function playstyleCard(c: ScryfallCard, qty = 1, commander = false): PlaystyleCard {
  const faces = c.card_faces ?? []
  const text = [c.oracle_text, ...faces.map((f) => f.oracle_text)].filter(Boolean).join('\n')
  const typeLine = c.type_line ?? faces.map((f) => f.type_line).filter(Boolean).join(' // ')
  const power = Number(c.power ?? faces[0]?.power)
  return {
    id: c.id,
    name: c.name,
    qty,
    commander,
    typeLine,
    // Rückseiten zählen nicht: ein MDFC-Land hat cmc 0, ein Zauber/Land den Wert der Vorderseite
    cmc: c.cmc ?? 0,
    // den eigenen Namen durch "this" ersetzen, damit "Whenever Foo attacks" wie "this" zählt
    text: selfNames(c).reduce((t, n) => t.split(n).join('this'), text).toLowerCase(),
    keywords: (c.keywords ?? []).map((k) => k.toLowerCase()),
    power: Number.isFinite(power) ? power : undefined,
  }
}

/** Voller Name und Kurzname („Geordi La Forge“ statt „Geordi La Forge, Innovator“), längster zuerst. */
function selfNames(c: ScryfallCard): string[] {
  const names = [c.name, ...c.name.split(' // '), ...(c.card_faces ?? []).map((f) => f.name)]
  const short = names.map((n) => n.split(', ')[0]).filter((n) => n.length >= 4)
  return [...new Set([...names, ...short])].sort((a, b) => b.length - a.length)
}

// ------------------------------------------------------------------ result

export type ArchetypeId = 'aggro' | 'midrange' | 'control' | 'ramp' | 'combo'

export interface Archetype {
  id: ArchetypeId
  label: string
  /** ein Satz für Einsteiger */
  text: string
}

export const ARCHETYPES: Record<ArchetypeId, Archetype> = {
  aggro: {
    id: 'aggro',
    label: 'Aggro',
    text: 'Greift früh und oft an. Viele günstige Kreaturen – das Deck will gewinnen, bevor die Gegner ihre großen Karten auf den Tisch bringen.',
  },
  midrange: {
    id: 'midrange',
    label: 'Midrange',
    text: 'Ausgewogen: solide Kreaturen, etwas Störung und Kartenvorteil. Das Deck passt sich der Partie an und wird im Lauf des Spiels stärker.',
  },
  control: {
    id: 'control',
    label: 'Kontrolle',
    text: 'Hält die Gegner mit Entfernung, Konterzaubern und Massenvernichtung in Schach und gewinnt spät, wenn die anderen keine Karten mehr haben.',
  },
  ramp: {
    id: 'ramp',
    label: 'Ramp',
    text: 'Baut schnell viel Mana auf, um früher als alle anderen riesige Kreaturen und Zauber zu spielen.',
  },
  combo: {
    id: 'combo',
    label: 'Combo',
    text: 'Sucht gezielt bestimmte Kartenkombinationen, die die Partie auf einen Schlag entscheiden können.',
  },
}

export interface Theme {
  id: string
  label: string
  /** worum es geht, für Einsteiger */
  text: string
  /** 0–1: wie stark das Deck darauf setzt */
  strength: number
  /** passende Karten, Commander zuerst */
  cards: { id: string; name: string }[]
  /** der Commander selbst gehört zum Thema */
  commander: boolean
}

export interface Meter {
  /** 0–1 */
  value: number
  label: string
  text: string
}

export interface Playstyle {
  archetype: Archetype
  /** zweite Tendenz, wenn sie fast so stark ist (z. B. „Midrange mit Ramp“) */
  secondary?: Archetype
  themes: Theme[]
  /** Tempo: wie früh das Deck Druck macht */
  speed: Meter
  /** Interaktion: wie viel es die Gegner stört */
  interaction: Meter
  /** Komplexität: wie viel man beim Spielen beachten muss */
  complexity: Meter
  /** ein Satz für die Kopfzeile */
  summary: string
  /** Rohwerte je Spielweise (Midrange = 1,35 als Mitte), für Feinabstimmung */
  scores: Record<ArchetypeId, number>
  stats: {
    nonland: number
    lands: number
    creatures: number
    avgCmc: number
    ramp: number
    draw: number
    removal: number
    wipes: number
    counterspells: number
    tutors: number
  }
}

// ------------------------------------------------------------------ themes

interface ThemeDef {
  id: string
  label: string
  text: string
  match: (c: PlaystyleCard) => boolean
  /** Karten (Kopien) ohne Commander, ab denen das Thema voll zählt */
  full: number
  /** so viele brauchen es mindestens, sonst kein Thema */
  min: number
}

const isType = (c: PlaystyleCard, t: string) => new RegExp(`\\b${t}\\b`, 'i').test(c.typeLine)
const has = (c: PlaystyleCard, re: RegExp) => re.test(c.text)
const kw = (c: PlaystyleCard, k: string) => c.keywords.includes(k)
const isLand = (c: PlaystyleCard) => /\bLand\b/.test(c.typeLine.split(' // ')[0])
const isCreature = (c: PlaystyleCard) => isType(c, 'Creature')

const CREATURE_TOKEN = /create[^.]*\b(\d+\/\d+|x\/x)[^.]*\btokens?\b|create[^.]*\bcreature tokens?\b|create (a|one|two|three|x|that many) [^.]*(soldier|zombie|goblin|spirit|saproling|elf|warrior|cat|bird|thopter|servo|insect|squirrel|rat|wolf|knight|angel|dragon|beast|human|faerie|vampire|myr|construct|drone|eldrazi|army|citizen|officer)s? tokens?/
const COUNTERS = /\+1\/\+1 counters?|proliferate/

const THEMES: ThemeDef[] = [
  {
    id: 'counters',
    label: '+1/+1-Marken',
    text: 'Deine Kreaturen bekommen +1/+1-Marken und wachsen von Runde zu Runde. Achte darauf, welche Karten Marken verteilen und welche davon profitieren.',
    match: (c) => has(c, COUNTERS) || kw(c, 'adapt') || kw(c, 'evolve') || kw(c, 'modular') || kw(c, 'outlast') || kw(c, 'bolster') || kw(c, 'support'),
    full: 18,
    min: 7,
  },
  {
    id: 'tokens',
    label: 'Spielmarken',
    text: 'Du erzeugst viele kleine Kreaturen-Spielmarken (Tokens) und gewinnst mit der Masse – oft mit Karten, die alle deine Kreaturen gleichzeitig stärker machen.',
    match: (c) => has(c, CREATURE_TOKEN) || kw(c, 'populate') || kw(c, 'amass') || kw(c, 'fabricate') || kw(c, 'incubate') || has(c, /creatures you control get \+\d/),
    full: 20,
    min: 9,
  },
  {
    id: 'aristocrats',
    label: 'Opfern',
    text: 'Du opferst eigene Kreaturen absichtlich und bekommst dafür etwas – Karten, Schaden an den Gegnern oder Lebenspunkte. Viele Spieler nennen das „Aristokraten“.',
    match: (c) =>
      has(c, /sacrifice (a|an|another|one|two|x|any number of) (other |nontoken )?(creatures?|artifacts?|permanents?)\b/) ||
      has(c, /whenever (a|another|one or more)( other)?( nontoken)? creatures? (you control )?(dies|die)/) ||
      kw(c, 'exploit') ||
      kw(c, 'casualty'),
    full: 14,
    min: 6,
  },
  {
    id: 'graveyard',
    label: 'Friedhof',
    text: 'Der Friedhof ist deine zweite Hand: Karten landen absichtlich dort und kommen wieder zurück, zum Beispiel Kreaturen, die du wiederbelebst.',
    match: (c) =>
      has(c, /(return|put) [^.]*from (your|a|any) graveyard[^.]*(to|onto) the battlefield|from your graveyard to your hand|cast [^.]*from your graveyard|mills? (\w+|x) cards?|surveil|dredge/) ||
      ['flashback', 'unearth', 'escape', 'embalm', 'eternalize', 'disturb', 'delve', 'dredge', 'scavenge', 'jump-start', 'retrace', 'encore'].some((k) => kw(c, k)),
    full: 16,
    min: 7,
  },
  {
    id: 'spells',
    label: 'Spontanzauber & Hexereien',
    text: 'Das Deck lebt von vielen Spontanzaubern und Hexereien („Spellslinger“): Jeder gewirkte Zauber löst etwas aus, zum Beispiel Schaden, Karten oder Spielmarken.',
    match: (c) => has(c, /instant (or|and) sorcery|instant and sorcery|noncreature spell|copy (target|that) (instant|spell)/) || kw(c, 'magecraft') || kw(c, 'prowess'),
    full: 10,
    min: 4,
  },
  {
    id: 'artifacts',
    label: 'Artefakte',
    text: 'Viele Artefakte – Ausrüstung, Manasteine oder Spielmarken wie Schätze – und Karten, die für jedes Artefakt einen Vorteil geben.',
    match: (c) => has(c, /artifacts? you control|artifact spell|whenever (an?|one or more) artifacts?|for each artifact|create [^.]*(treasure|clue|food|thopter|servo|powerstone|map) tokens?/) || kw(c, 'affinity') || kw(c, 'improvise') || kw(c, 'metalcraft'),
    full: 14,
    min: 6,
  },
  {
    id: 'enchantments',
    label: 'Verzauberungen',
    text: 'Viele Verzauberungen und Karten, die belohnen, wenn du eine spielst („Konstellation“). Verzauberungen bleiben liegen und bauen nach und nach Vorteil auf.',
    match: (c) => has(c, /enchantment spell|enchantments? you control|whenever (an?|another) enchantment|for each enchantment/) || kw(c, 'constellation'),
    full: 10,
    min: 5,
  },
  {
    id: 'voltron',
    label: 'Ausrüstung & Auren',
    text: 'Du rüstest eine Kreatur – meist den Commander – mit Ausrüstungen und Auren aus und gewinnst mit Commander-Schaden: 21 Schaden vom selben Commander genügen.',
    match: (c) => isType(c, 'Equipment') || (isType(c, 'Aura') && has(c, /enchanted creature (gets|has)/)) || has(c, /equipped creature|attach|aura spell|equipment you control/),
    full: 14,
    min: 7,
  },
  {
    id: 'draw',
    label: 'Karten ziehen',
    text: 'Viel Kartenziehen – und Karten, die belohnen, wenn du mehrere Karten in einem Zug ziehst. Du hast fast immer Möglichkeiten auf der Hand.',
    match: (c) => has(c, /whenever (you|a player) draws? (a|your (second|third)|one or more) cards?|for each card (you('ve)?|drawn)|each player draws/),
    full: 10,
    min: 5,
  },
  {
    id: 'minus',
    label: '-1/-1-Marken',
    text: 'Du verteilst -1/-1-Marken auf Kreaturen der Gegner (und manchmal auf deine eigenen, die davon profitieren). Kleine Kreaturen sterben daran nach und nach.',
    match: (c) => has(c, /-1\/-1 counters?/) || kw(c, 'wither') || kw(c, 'persist') || kw(c, 'blight'),
    full: 12,
    min: 6,
  },
  {
    id: 'toughness',
    label: 'Widerstandskraft',
    text: 'Kreaturen mit hoher Widerstandskraft – oft Mauern mit Verteidiger – greifen trotzdem an, weil sie ihren Kampfschaden in Höhe ihrer Widerstandskraft zuweisen.',
    match: (c) => has(c, /damage equal to its toughness|assigns? combat damage equal to (its|their) toughness|defender/) || kw(c, 'defender'),
    full: 10,
    min: 5,
  },
  {
    id: 'lifegain',
    label: 'Lebenspunkte',
    text: 'Du gewinnst ständig Lebenspunkte – und Karten im Deck machen daraus Vorteile wie Kartenziehen, Marken oder Schaden an den Gegnern.',
    match: (c) => has(c, /you gain (\d+|x|that much|life)|gain \d+ life|whenever you gain life|lifelink/) || kw(c, 'lifelink'),
    full: 14,
    min: 7,
  },
  {
    id: 'landfall',
    label: 'Länder',
    text: 'Jedes Land, das ins Spiel kommt, löst etwas aus („Landfall“). Das Deck spielt mehr Länder pro Zug als üblich und holt sie aus der Bibliothek.',
    match: (c) => kw(c, 'landfall') || has(c, /whenever a land( you control)? enters|play an additional land|play two additional lands|put a land card from your hand onto the battlefield|lands? you control enter/),
    full: 12,
    min: 6,
  },
  {
    id: 'blink',
    label: 'Blinken',
    text: 'Du schickst eigene Kreaturen kurz ins Exil und holst sie sofort zurück („Blinken“), um ihre Fähigkeiten beim Ins-Spiel-Kommen noch einmal auszulösen.',
    match: (c) => has(c, /exile [^.]*(you control|target creature)[^.]*(then )?return (it|that card|them|those cards) to the battlefield|return (it|that card|them) to the battlefield under (its|their) owner's control/),
    full: 10,
    min: 5,
  },
  {
    id: 'drain',
    label: 'Direktschaden',
    text: 'Die Gegner verlieren Stück für Stück Leben, ohne dass du angreifen musst – zum Beispiel jedes Mal, wenn etwas stirbt oder du einen Zauber wirkst.',
    match: (c) => has(c, /each opponent loses (\d+|x|that much) life|deals? (\d+|x) damage to each opponent|target (player|opponent) loses (\d+|x) life/),
    full: 12,
    min: 6,
  },
  {
    id: 'mill',
    label: 'Bibliothek der Gegner',
    text: 'Die Gegner legen Karten aus ihrer Bibliothek auf den Friedhof („Mill“). Wer nicht mehr ziehen kann, verliert.',
    match: (c) => has(c, /(target|each) (player|opponent)s? mills?|mills? [^.]*each opponent/),
    full: 10,
    min: 5,
  },
  {
    id: 'goad',
    label: 'Gegner gegeneinander',
    text: 'Du zwingst gegnerische Kreaturen, sich gegenseitig anzugreifen („Goad“), und hältst dich selbst aus dem Kampf heraus.',
    match: (c) => kw(c, 'goad') || has(c, /\bgoad|attacks each combat if able|can't attack you/),
    full: 8,
    min: 4,
  },
  {
    id: 'poison',
    label: 'Giftmarken',
    text: 'Zehn Giftmarken lassen einen Spieler verlieren – egal wie viele Lebenspunkte er noch hat. Achte auf Infizieren, Toxisch und Vermehren.',
    match: (c) => kw(c, 'infect') || kw(c, 'toxic') || kw(c, 'poisonous') || has(c, /poison counters?/),
    full: 12,
    min: 6,
  },
  {
    id: 'superfriends',
    label: 'Planeswalker',
    text: 'Viele Planeswalker: Sie bleiben liegen und geben jede Runde einen Vorteil, müssen aber vor Angriffen der Gegner beschützt werden.',
    match: (c) => isType(c, 'Planeswalker') || has(c, /loyalty abilit|planeswalkers? you control/),
    full: 10,
    min: 6,
  },
  {
    id: 'combat',
    label: 'Angriff',
    text: 'Kreaturen, die beim Angreifen stärker werden oder Vorteile bringen – manchmal sogar mit zusätzlichen Kampfphasen.',
    match: (c) => has(c, /whenever (this|a creature you control|one or more creatures you control|you attack)[^.]* attacks?|additional combat phase|attacking creatures you control get/) || kw(c, 'myriad') || kw(c, 'battle cry') || kw(c, 'melee') || kw(c, 'exalted'),
    full: 14,
    min: 7,
  },
]

// ------------------------------------------------------------------ typal

/** Deutsche Namen der häufigsten Kreaturentypen für die Anzeige. */
const TYPE_DE: Record<string, string> = {
  Elf: 'Elfen', Zombie: 'Zombies', Dragon: 'Drachen', Goblin: 'Goblins', Vampire: 'Vampire', Angel: 'Engel', Wizard: 'Zauberer',
  Merfolk: 'Meervolk', Dinosaur: 'Dinosaurier', Sliver: 'Slivers', Cat: 'Katzen', Knight: 'Ritter', Soldier: 'Soldaten', Spirit: 'Geister',
  Human: 'Menschen', Beast: 'Bestien', Pirate: 'Piraten', Rat: 'Ratten', Snake: 'Schlangen', Squirrel: 'Eichhörnchen', Faerie: 'Feen',
  Demon: 'Dämonen', Hydra: 'Hydren', Wolf: 'Wölfe', Werewolf: 'Werwölfe', Ninja: 'Ninjas', Rogue: 'Schurken', Warrior: 'Krieger',
  Cleric: 'Kleriker', Dog: 'Hunde', Bird: 'Vögel', Eldrazi: 'Eldrazi', Elemental: 'Elementare', Horror: 'Horrors', Insect: 'Insekten',
  Myr: 'Myr', Shapeshifter: 'Gestaltwandler', Sphinx: 'Sphinxen', Giant: 'Riesen', Dwarf: 'Zwerge', Kithkin: 'Kithkin', Treefolk: 'Baumvolk',
  Fungus: 'Pilze', Saproling: 'Saprolinge', Phyrexian: 'Phyrexianer', Assassin: 'Assassinen', Samurai: 'Samurai', Artificer: 'Artefaktschmiede',
  Druid: 'Druiden', Shaman: 'Schamanen', Monk: 'Mönche', Bat: 'Fledermäuse', Rabbit: 'Hasen', Mouse: 'Mäuse', Frog: 'Frösche',
  Otter: 'Otter', Lizard: 'Echsen', Crab: 'Krabben', Ooze: 'Schlicke', Wurm: 'Würmer', Kraken: 'Kraken', Octopus: 'Kraken', Golem: 'Golems',
  Construct: 'Konstrukte', Hero: 'Helden', Villain: 'Schurken', Mutant: 'Mutanten', Klingon: 'Klingonen', 'Time Lord': 'Time Lords', Alien: 'Aliens', Detective: 'Detektive', Ally: 'Verbündete', Robot: 'Roboter', Avatar: 'Avatare', God: 'Götter', Minotaur: 'Minotauren', Centaur: 'Zentauren', Unicorn: 'Einhörner',
}
/** Typen, die fast jedes Deck nebenbei hat – zählen nur, wenn der Commander sie nennt. */
const COMMON_TYPES = new Set(['Human', 'Wizard', 'Soldier', 'Warrior', 'Cleric', 'Shaman', 'Rogue', 'Druid', 'Knight', 'Artificer', 'Scout', 'Advisor', 'Citizen', 'Noble', 'Peasant', 'Monk', 'Berserker', 'Phyrexian'])

function creatureTypes(c: PlaystyleCard): string[] {
  const parts = c.typeLine.split(' // ').filter((p) => /\bCreature\b|\bKindred\b|\bTribal\b/.test(p))
  // „Time Lord“ ist der einzige Kreaturentyp aus zwei Wörtern
  return parts.flatMap((p) => (p.split(/\s+[—-]\s+/)[1] ?? '').replace(/Time Lord/g, 'Time_Lord').split(/\s+/).filter(Boolean).map((t) => t.replace('_', ' ')))
}

function typalTheme(cards: PlaystyleCard[], commanders: PlaystyleCard[]): Theme | undefined {
  const count = new Map<string, number>()
  const changelings = cards.filter((c) => !c.commander && (kw(c, 'changeling') || has(c, /is every creature type/))).reduce((s, c) => s + c.qty, 0)
  for (const c of cards) {
    if (c.commander) continue
    for (const t of new Set(creatureTypes(c))) count.set(t, (count.get(t) ?? 0) + c.qty)
  }
  const creatures = cards.filter((c) => !c.commander && isCreature(c)).reduce((s, c) => s + c.qty, 0)
  let best: [string, number] | undefined
  for (const [t, n] of count) {
    const named = commanders.some((c) => new RegExp(`\\b${t.toLowerCase()}s?\\b`).test(c.text))
    const need = COMMON_TYPES.has(t) ? (named ? 12 : 99) : named ? 8 : 14
    const total = n + changelings
    if (total >= need && total >= creatures * 0.3 && (!best || total > best[1])) best = [t, total]
  }
  if (!best) return undefined
  const [t, n] = best
  const plural = TYPE_DE[t] ?? t
  const named = commanders.filter((c) => creatureTypes(c).includes(t) || new RegExp(`\\b${t.toLowerCase()}s?\\b`).test(c.text))
  const members = cards.filter((c) => !c.commander && (creatureTypes(c).includes(t) || kw(c, 'changeling')))
  return {
    id: `typal-${t.toLowerCase().replace(/\s+/g, "-")}`,
    label: plural,
    text: `Ein Stammes-Deck („Typal“): Fast alle Kreaturen sind ${plural} und stärken sich gegenseitig. Je mehr davon im Spiel sind, desto besser.`,
    strength: Math.min(1, n / 25),
    cards: [...named, ...members].slice(0, 8).map((c) => ({ id: c.id, name: c.name })),
    commander: named.length > 0,
  }
}

// ------------------------------------------------------------------ roles

const RAMP = (c: PlaystyleCard) =>
  !isLand(c) &&
  (has(c, /\{t\}[^.:]*: add (\{|one mana|two mana|three mana|mana|x mana|an amount)|search your library for (a|an|up to (two|three)|two)[^.]*\b(basic )?(land|forest|plains|island|swamp|mountain)s?\b[^.]*(onto the battlefield|put (it|them) onto)|create [^.]*treasure tokens?|put [^.]*land cards? [^.]*onto the battlefield|play an additional land/) ||
    (isType(c, 'Artifact') && has(c, /add \{/)))
const DRAW = (c: PlaystyleCard) => has(c, /\bdraws? (a|two|three|four|five|x|that many|\d+) cards?|draw cards? equal|investigate|connives?/)
const REMOVAL = (c: PlaystyleCard) =>
  has(c, /(destroy|exile) (target|up to (one|two|three) target) [^.]*(creature|artifact|enchantment|planeswalker|permanent|nonland)|deals? (\d+|x|damage equal)[^.]* damage to (any target|target creature|target (attacking|blocking) creature|target planeswalker|another target)|target creature gets -\d|return target [^.]*(creature|nonland permanent)[^.]* to its owner's hand|fights? (target|another target|up to one target)/)
const WIPE = (c: PlaystyleCard) => has(c, /(destroy|exile) all (creatures|nonland permanents|artifacts|enchantments|other creatures|permanents)|(destroy|exile) each (creature|nonland permanent)|all creatures get -\d|deals? (\d+|x) damage to each creature|return all (nonland permanents|creatures) to/)
const COUNTERSPELL = (c: PlaystyleCard) => has(c, /counter target (spell|noncreature spell|creature spell|instant|activated|ability)|counter (it|that spell) unless/)
const TUTOR = (c: PlaystyleCard) => has(c, /search your library for (a|an|any) card\b|search your library for (an?|any) (instant|sorcery|artifact|enchantment|creature) card(?! with mana value)(?![^.]*basic)/)
const HASTE = (c: PlaystyleCard) => kw(c, 'haste') || has(c, /(have|gain|has) haste/)
const EVASION = (c: PlaystyleCard) => ['flying', 'menace', 'trample', 'double strike', 'unblockable', 'shadow', 'horsemanship', 'first strike'].some((k) => kw(c, k)) || has(c, /can't be blocked/)

/** Karten, deren Auslöser und Fähigkeiten man beim Spielen im Kopf behalten muss. */
const FIDDLY = (c: PlaystyleCard) => {
  let n = 0
  n += (c.text.match(/\bwhenever\b|\bat the beginning of\b/g) ?? []).length
  n += (c.text.match(/^[^\n]*\{[^}]+\}[^\n]*:/gm) ?? []).length * 0.6
  if (isType(c, 'Instant') || kw(c, 'flash')) n += 0.6
  if (has(c, /\b(copy|exile the top|you may cast|choose one|choose two|storm|cascade|stack)\b/)) n += 0.5
  return n
}

/** Für Tests und Feinabstimmung. */
export const ROLES = { ramp: RAMP, draw: DRAW, removal: REMOVAL, wipe: WIPE, counterspell: COUNTERSPELL, tutor: TUTOR, fiddly: FIDDLY }

// ------------------------------------------------------------------ analysis

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const sumQty = (cs: PlaystyleCard[]) => cs.reduce((s, c) => s + c.qty, 0)
const CMD_WEIGHT = 4

export function analyzePlaystyle(all: PlaystyleCard[], opts: { combos?: number } = {}): Playstyle {
  const commanders = all.filter((c) => c.commander)
  const main = all.filter((c) => !c.commander)
  const lands = main.filter(isLand)
  const spells = main.filter((c) => !isLand(c))
  const nonland = Math.max(1, sumQty(spells))
  const creatures = spells.filter(isCreature)
  const creatureCount = sumQty(creatures)
  const avgCmc = spells.reduce((s, c) => s + c.cmc * c.qty, 0) / nonland

  const count = (f: (c: PlaystyleCard) => boolean) => sumQty(spells.filter(f))
  const ramp = count(RAMP)
  const threats = spells.filter((c) => !RAMP(c))
  const threatCmc = threats.reduce((s, c) => s + c.cmc * c.qty, 0) / Math.max(1, sumQty(threats))
  const draw = count(DRAW)
  const removal = count((c) => REMOVAL(c) && !WIPE(c))
  const wipes = count(WIPE)
  const counterspells = count(COUNTERSPELL)
  const tutors = count(TUTOR)
  const cheap = sumQty(spells.filter((c) => c.cmc <= 2))
  const big = sumQty(spells.filter((c) => c.cmc >= 6))
  const haste = count(HASTE) + commanders.filter(HASTE).length * 2
  const evasive = sumQty(creatures.filter(EVASION))
  const attackers = count((c) => has(c, /whenever [^.]* attacks|attacking creatures|additional combat phase|attacks each combat/)) + commanders.filter((c) => has(c, /attacks?/)).length * 2

  // ---------------- themes
  const scale = 100 / Math.max(60, nonland + sumQty(lands)) // Listen unter 100 Karten hochrechnen
  const themes: Theme[] = []
  for (const t of THEMES) {
    const hitsCmd = commanders.filter(t.match)
    const hits = main.filter((c) => (t.id === 'landfall' || !isLand(c)) && t.match(c))
    const n = sumQty(hits) * scale
    if (t.id === 'combat' && hitsCmd.length === 0 && n < t.full) continue // fast jedes Deck greift an
    if (n < t.min && !(hitsCmd.length && n >= t.min / 2)) continue
    const strength = clamp01((n + hitsCmd.length * CMD_WEIGHT) / (t.full + CMD_WEIGHT))
    themes.push({
      id: t.id,
      label: t.label,
      text: t.text,
      strength,
      commander: hitsCmd.length > 0,
      cards: [...hitsCmd, ...hits.sort((a, b) => b.cmc - a.cmc)].slice(0, 8).map((c) => ({ id: c.id, name: c.name })),
    })
  }
  const typal = typalTheme(all, commanders)
  if (typal) themes.push(typal)
  const filtered = themes
  // Themen des Commanders wiegen mehr; höchstens vier
  const rank = (t: Theme) => t.strength + (t.commander ? 0.35 : 0)
  filtered.sort((a, b) => rank(b) - rank(a))
  const top = filtered.filter((t) => t.strength >= 0.4 || t.commander).slice(0, 4)

  // ---------------- meters
  const speedRaw = 0.55 * clamp01((4.2 - avgCmc) / 2) + 0.25 * clamp01(cheap / nonland / 0.45) + 0.2 * clamp01((haste + attackers) / 14)
  const interactionRaw = clamp01((removal + counterspells * 1.2 + wipes * 1.5) / 22)
  // Auslöser/Fähigkeiten pro Karte ohne Länder: ~0,5 bei einfachen Decks, ~0,8 bei Precons, ab ~1,1 viel
  const fiddly = (spells.reduce((s, c) => s + FIDDLY(c) * c.qty, 0) + commanders.reduce((s, c) => s + FIDDLY(c) * 3, 0)) / (nonland + commanders.length * 3)
  const complexityRaw = clamp01((fiddly - 0.45) / 0.9 + (tutors >= 5 ? 0.1 : 0) + ((opts.combos ?? 0) > 0 ? 0.1 : 0))

  // ---------------- archetype
  const creatureShare = creatureCount / nonland
  const scores: Record<ArchetypeId, number> = {
    // ohne Mana-Karten: günstige Manasteine machen ein Deck nicht aggressiv
    aggro:
      (0.8 * clamp01((3.3 - threatCmc) / 0.8) + 0.8 * clamp01((creatureShare - 0.38) / 0.15) + 0.9 * clamp01((haste + attackers + evasive * 0.3 - 6) / 14)) *
      (creatureShare >= 0.38 ? 1 : 0.5) *
      (threatCmc > 3.8 ? 0.6 : 1), // viele Flieger und Angriffs-Auslöser bei teuren Drachen sind kein Aggro
    control: 1.4 * clamp01((removal + counterspells * 1.3 + wipes * 2 - 12) / 14) + clamp01((draw - 10) / 12) + clamp01((0.35 - creatureShare) / 0.2),
    ramp: 1.4 * clamp01((ramp - 12) / 8) + clamp01((avgCmc - 3.6) / 0.8) + clamp01((big - 6) / 8),
    combo: 1.5 * clamp01((opts.combos ?? 0) / 2) + clamp01((tutors - 3) / 5),
    midrange: 1.35,
  }
  const ranked = (Object.keys(scores) as ArchetypeId[]).sort((a, b) => scores[b] - scores[a])
  const first = ranked[0]
  // Tendenz: knapp hinter der Spielweise – bei Midrange reicht eine deutliche Neigung (ab 1,1)
  const second = ranked.find((a) => a !== first && a !== 'midrange' && (first === 'midrange' ? scores[a] >= 1.1 : scores[a] >= scores[first] - 0.25 && scores[a] > 1.35))
  const archetype = ARCHETYPES[first]
  const secondary = second ? ARCHETYPES[second] : undefined

  const level = (v: number, labels: [string, string, string]) => labels[meterLevel(v)]
  const speed: Meter = {
    value: speedRaw,
    label: level(speedRaw, ['Langsam', 'Mittel', 'Schnell']),
    text: `Ø Manawert ${avgCmc.toFixed(1).replace('.', ',')} ohne Länder, ${cheap} Karten kosten 2 oder weniger.`,
  }
  const interaction: Meter = {
    value: interactionRaw,
    label: level(interactionRaw, ['Wenig', 'Mittel', 'Viel']),
    text: `${removal} gezielte Entfernung, ${wipes} Massenvernichtung, ${counterspells} Konterzauber.`,
  }
  const complexity: Meter = {
    value: complexityRaw,
    label: level(complexityRaw, ['Einsteigerfreundlich', 'Mittel', 'Anspruchsvoll']),
    text: complexityRaw < 0.36 ? 'Wenige Auslöser und Fähigkeiten – gut zum Lernen.' : complexityRaw < 0.66 ? 'Einige Auslöser und Fähigkeiten, die man im Blick behalten muss.' : 'Viele Auslöser, Fähigkeiten und Entscheidungen pro Zug.',
  }

  return {
    archetype,
    secondary,
    themes: top,
    speed,
    interaction,
    complexity,
    summary: summarize(archetype, secondary, top),
    scores,
    stats: { nonland, lands: sumQty(lands), creatures: creatureCount, avgCmc, ramp, draw, removal, wipes, counterspells, tutors },
  }
}

function listDe(xs: string[]) {
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} und ${xs[xs.length - 1]}`
}

function summarize(a: Archetype, b: Archetype | undefined, themes: Theme[]): string {
  const kind = b ? `${a.label}-Deck mit ${b.label}-Einschlag` : `${a.label}-Deck`
  const t = themes.slice(0, 3).map((x) => x.label)
  return t.length ? `${kind} rund um ${listDe(t)}.` : `${kind} ohne festes Thema.`
}

// ------------------------------------------------------------------ compact form (Precon-Liste)

/** Steigt, wenn sich die Erkennung ändert – vorberechnete und zwischengespeicherte Werte werden dann neu ermittelt. */
export const PLAYSTYLE_VERSION = 1

/** Kurzfassung für Listen: Spielweise, Themen (id + Name) und die drei Balken (0–100). */
export interface PlaystyleSummary {
  a: ArchetypeId
  b?: ArchetypeId
  t: [string, string][]
  s: number
  i: number
  c: number
}

export function summarizePlaystyle(p: Playstyle): PlaystyleSummary {
  return {
    a: p.archetype.id,
    ...(p.secondary ? { b: p.secondary.id } : {}),
    t: p.themes.map((t) => [t.id, t.label]),
    s: Math.round(p.speed.value * 100),
    i: Math.round(p.interaction.value * 100),
    c: Math.round(p.complexity.value * 100),
  }
}

/** Stufe eines Balkens wie in der Detailansicht: 0 niedrig, 1 mittel, 2 hoch. */
export const meterLevel = (v01: number) => (v01 < 0.36 ? 0 : v01 < 0.66 ? 1 : 2)

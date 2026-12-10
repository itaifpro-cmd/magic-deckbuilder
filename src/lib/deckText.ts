/**
 * Plain-text decklist import/export. Understands the common formats from
 * Moxfield, Archidekt, MTG Arena, MTGO and EDHREC:
 *   1 Sol Ring
 *   1x Sol Ring (C21) 263
 *   Commander / Deck / Sideboard headers, "// Commander" comments, "*CMDR*" tags
 */
export interface ParsedLine {
  qty: number
  name: string
  set?: string
  collector?: string
  section: 'commander' | 'main' | 'side' | 'maybe'
}

export function parseDeckText(text: string): ParsedLine[] {
  const out: ParsedLine[] = []
  let section: ParsedLine['section'] = 'main'
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line) continue
    const header = line.replace(/^\/\/\s*|^#\s*/, '').replace(/:$/, '').toLowerCase()
    if (/^(commander|commanders|befehlshaber)( \(\d+\))?$/.test(header)) { section = 'commander'; continue }
    if (/^(deck|main|mainboard|maindeck|companion)( \(\d+\))?$/.test(header)) { section = 'main'; continue }
    if (/^(sideboard|side)( \(\d+\))?$/.test(header)) { section = 'side'; continue }
    if (/^(maybeboard|maybe|considering)( \(\d+\))?$/.test(header)) { section = 'maybe'; continue }
    if (line.startsWith('//') || line.startsWith('#')) continue
    if (/^(about|name)\s/i.test(line)) continue
    let lineSection = section
    if (/\*CMDR\*|\[commander\]|\[Commander\{top\}\]/i.test(line)) lineSection = 'commander'
    line = line.replace(/\*CMDR\*|\*F\*|\*E\*|\[[^\]]*\]|\^[^^]*\^/gi, '').trim()
    const m = line.match(/^(?:SB:\s*)?(\d+)\s*x?\s+(.+)$/i)
    let qty = 1
    let rest = line
    if (m) {
      qty = Number(m[1])
      rest = m[2]
    }
    let set: string | undefined
    let collector: string | undefined
    const sm = rest.match(/^(.*?)\s+\(([A-Za-z0-9]{2,6})\)\s*([\w★-]+)?\s*$/)
    if (sm) {
      rest = sm[1]
      set = sm[2].toLowerCase()
      collector = sm[3]
    }
    const name = rest.replace(/\s+#.*$/, '').trim()
    if (!name) continue
    out.push({ qty, name, set, collector, section: lineSection })
  }
  return out
}

export function exportDeckText(commanders: string[], cards: { name: string; qty: number }[], format: 'moxfield' | 'arena' = 'moxfield'): string {
  if (format === 'arena') {
    return ['Commander', ...commanders.map((c) => `1 ${c}`), '', 'Deck', ...cards.map((c) => `${c.qty} ${c.name}`)].join('\n')
  }
  return [...commanders.map((c) => `1 ${c} *CMDR*`), ...cards.map((c) => `${c.qty} ${c.name}`)].join('\n')
}

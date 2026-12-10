/** Small German date helpers (ISO yyyy-mm-dd in, readable text out). */

const DAY = 86_400_000

function parse(iso: string) {
  // treat yyyy-mm-dd as local date (avoid timezone shifts)
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function formatDate(iso?: string, style: 'short' | 'long' | 'month' = 'short') {
  if (!iso) return ''
  const d = parse(iso)
  if (style === 'month') return d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
  if (style === 'long') return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** Whole days from today until `iso` (negative = past). */
export function daysUntil(iso: string) {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((parse(iso).getTime() - today.getTime()) / DAY)
}

/** "heute", "morgen", "in 12 Tagen", "vor 3 Tagen", "in 4 Monaten" … */
export function relativeDays(iso: string) {
  const n = daysUntil(iso)
  if (n === 0) return 'heute'
  if (n === 1) return 'morgen'
  if (n === -1) return 'gestern'
  const abs = Math.abs(n)
  const unit = abs >= 60 ? `${Math.round(abs / 30)} Monaten` : abs >= 14 ? `${Math.round(abs / 7)} Wochen` : `${abs} Tagen`
  return n > 0 ? `in ${unit}` : `vor ${unit}`
}

export function isFuture(iso?: string) {
  return !!iso && iso.slice(0, 10) > todayIso()
}

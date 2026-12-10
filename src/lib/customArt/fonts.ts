/**
 * Card fonts.
 *
 * The official Magic fonts (Beleren for names / type lines, MPlantin for rules text) are licensed
 * and cannot be shipped with the app. We use the closest free fonts (Faustina ≈ Beleren,
 * Gelasio ≈ MPlantin, Montserrat ≈ Gotham). Users who own the official fonts can add the files in the editor – they
 * stay on the device (IndexedDB) and take precedence.
 */
import { createStore, del, get, set } from 'idb-keyval'
import '@fontsource-variable/faustina/wght.css'
import '@fontsource-variable/faustina/wght-italic.css'
import '@fontsource-variable/gelasio/wght.css'
import '@fontsource-variable/gelasio/wght-italic.css'
import '@fontsource-variable/montserrat/wght.css'

export type UserFontSlot = 'name' | 'rules' | 'italic' | 'info'

const FAMILY: Record<UserFontSlot, string> = { name: 'CZ Card Name', rules: 'CZ Card Rules', italic: 'CZ Card Italic', info: 'CZ Card Info' }

export const NAME_FONT = `'${FAMILY.name}', 'Faustina Variable', Faustina, Georgia, serif`
export const RULES_FONT = `'${FAMILY.rules}', 'Gelasio Variable', Gelasio, Georgia, 'Times New Roman', serif`
/** italic rules text: an uploaded italic first, then the uploaded regular (synthetic slant), then Gelasio italic */
export const ITALIC_FONT = `'${FAMILY.italic}', 'Gelasio Variable', Gelasio, Georgia, serif`
/** collector line (Gotham on the cards; Montserrat is its closest free match) */
export const INFO_FONT = `'${FAMILY.info}', 'Montserrat Variable', Montserrat, 'Segoe UI', Roboto, Arial, sans-serif`

export const SLOT_LABEL: Record<UserFontSlot, string> = {
  name: 'Name & Typzeile (z. B. Beleren Bold)',
  rules: 'Regeltext (z. B. MPlantin)',
  italic: 'Kursiv (z. B. MPlantin Italic)',
  info: 'Sammlerzeile unten (z. B. Gotham Medium)',
}

const store = createStore('manaforge-card-fonts', 'fonts')
const loaded = new Map<UserFontSlot, FontFace>()
let userReady: Promise<void> | undefined

async function register(slot: UserFontSlot, file: Blob) {
  const old = loaded.get(slot)
  if (old) document.fonts.delete(old)
  const face = new FontFace(FAMILY[slot], await file.arrayBuffer(), slot === 'italic' ? { style: 'italic' } : {})
  await face.load()
  document.fonts.add(face)
  loaded.set(slot, face)
}

function loadUserFonts() {
  userReady ??= (async () => {
    for (const slot of Object.keys(FAMILY) as UserFontSlot[]) {
      try {
        const rec = await get<{ name: string; blob: Blob }>(slot, store)
        if (rec) await register(slot, rec.blob)
      } catch {
        /* a broken font file is ignored */
      }
    }
  })()
  return userReady
}

let ready: Promise<unknown> | undefined
export function loadCardFonts() {
  ready ??= loadUserFonts().then(() =>
    Promise.all([
      document.fonts.load(`700 40px ${NAME_FONT}`),
      document.fonts.load(`400 40px ${RULES_FONT}`),
      document.fonts.load(`italic 400 40px ${ITALIC_FONT}`),
      document.fonts.load(`italic 600 40px ${ITALIC_FONT}`),
      document.fonts.load(`500 20px ${INFO_FONT}`),
    ]).catch(() => undefined),
  )
  return ready
}

/** Name of the uploaded file per slot (editor UI). */
export async function userFontNames(): Promise<Partial<Record<UserFontSlot, string>>> {
  const out: Partial<Record<UserFontSlot, string>> = {}
  for (const slot of Object.keys(FAMILY) as UserFontSlot[]) {
    const rec = await get<{ name: string; blob: Blob }>(slot, store).catch(() => undefined)
    if (rec) out[slot] = rec.name
  }
  return out
}

export async function setUserFont(slot: UserFontSlot, file: File | null) {
  if (!file) {
    await del(slot, store)
    const old = loaded.get(slot)
    if (old) document.fonts.delete(old)
    loaded.delete(slot)
    return
  }
  await register(slot, file) // throws on files that are no font
  await set(slot, { name: file.name, blob: file }, store)
}

/**
 * Editor for own artworks ("Eigene Artworks"): take an existing card, swap picture, name and
 * artist, choose an official frame design and colour. Live preview, drag & drop / paste / file /
 * URL / art of another card, pan-zoom-rotate on the preview, print-resolution save.
 * Loaded lazily (bundles the card fonts).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  Eye,
  FlipHorizontal2,
  ImagePlus,
  Link2,
  Maximize,
  Minimize,
  RotateCcw,
  RotateCw,
  Search,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Segmented, Spinner, TextInput, Toggle } from '@/components/ui/controls'
import { confirmDialog } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import { cardImage, getCardById, getCardByName, getSets, searchCards, setIconUrl, type ScryfallCard, type ScryfallSet } from '@/lib/scryfall'
import { artWindow, autoColor, designOf, FRAME_SWATCH, faceOf, framedSupported, hasReminder, renderCustomCard, type RenderSpec } from '@/lib/customArt/render'
import { blobFromUrl, effectiveDpi, loadCrossOrigin, normaliseSource, pictureFromBlob, pictureSize, type Picture } from '@/lib/customArt/image'
import { COLOR_LABEL, DEFAULT_FOOTER, DEFAULT_TRANSFORM, FRAME_HINT, FRAME_LABEL, RARITIES, RARITY_LABEL, type ArtTransform, type FrameColor, type FrameStyle, type Rarity } from '@/lib/customArt/types'
import { customSourceBlob, useCustomArts } from '@/store/customArts'
import { useDecks } from '@/store/decks'
import { setUserFont, setUserFontFromUrl, SLOT_LABEL, userFontNames, type UserFontSlot } from '@/lib/customArt/fonts'
import { hasImageDrag, imageFromDataTransfer, type CustomArtTarget } from './editorStore'
import { centerToT, fitZoom, geoOf, NO_GUIDES, snapMove, TransformBox, useElementSize, type Guides, type StageCtx } from './TransformBox'

const PREVIEW_W = 760
const FRAMES: FrameStyle[] = ['original', 'extended', 'fullart', 'textless']
const COLORS: FrameColor[] = ['auto', 'W', 'U', 'B', 'R', 'G', 'M', 'A', 'L']

interface Pic {
  picture: Picture
  /** original file (own pictures) */
  blob?: Blob
  /** default = the card's own art, user = new picture, stored = saved picture of this artwork */
  kind: 'default' | 'user' | 'stored'
  label?: string
}

type FlavorMode = 'card' | 'custom' | 'none'

function defaultSpec(card: ScryfallCard, face = 0): RenderSpec {
  const f = faceOf(card, face)
  return {
    name: f.name,
    oracleName: f.name,
    showOracleName: true,
    artist: card.card_faces?.[face]?.image_uris ? ((card.card_faces[face] as { artist?: string }).artist ?? card.artist ?? '') : (card.artist ?? ''),
    frame: 'original',
    color: 'auto',
    transform: { ...DEFAULT_TRANSFORM },
    flavorText: null,
    face,
  }
}

const isDfc = (c: ScryfallCard) => (c.card_faces?.length ?? 0) > 1 && !!c.card_faces?.[1]?.image_uris

export default function CustomArtEditor({ target, onClose }: { target: CustomArtTarget; onClose: () => void }) {
  const existing = useMemo(() => (target.artId ? useCustomArts.getState().byId(target.artId) : undefined), [target.artId])
  const [card, setCard] = useState<ScryfallCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [spec, setSpecState] = useState<RenderSpec | null>(null)
  const [pic, setPic] = useState<Pic | null>(null)
  const [picBusy, setPicBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [compare, setCompare] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [useInDeck, setUseInDeck] = useState(true)
  const [everywhere, setEverywhere] = useState(false)
  const dirty = useRef(false)
  const frameTouched = useRef(!!existing)
  const autoArtist = useRef<string | null>(null)

  const setSpec = useCallback((patch: Partial<RenderSpec> | ((s: RenderSpec) => Partial<RenderSpec>)) => {
    dirty.current = true
    setSpecState((s) => (s ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s))
  }, [])
  const setTransform = useCallback((fn: (t: ArtTransform) => ArtTransform) => setSpec((s) => ({ transform: fn(s.transform) })), [setSpec])

  // ------------------------------------------------------------ loading
  const loadDefaultArt = useCallback(async (c: ScryfallCard, face: number) => {
    const url = cardImage(c, 'art_crop', face)
    if (!url) return setPic(null)
    try {
      const img = await loadCrossOrigin(url)
      setPic({ picture: img, kind: 'default', label: 'Artwork der Karte' })
    } catch {
      setPic(null)
    }
  }, [])

  const usePicture = useCallback(async (blob: Blob, label?: string, artist?: string) => {
    setPicBusy(true)
    try {
      const picture = await pictureFromBlob(blob)
      dirty.current = true
      setPic({ picture, blob, kind: 'user', label: label ?? ((blob as File).name || 'Eigenes Bild') })
      // a new picture: start centred and filling the window again
      setSpecState((s) => {
        if (!s) return s
        const next = { ...s, transform: { ...DEFAULT_TRANSFORM } }
        if (artist !== undefined) next.artist = artist
        else if (autoArtist.current !== null && s.artist === autoArtist.current) next.artist = ''
        autoArtist.current = artist ?? null
        // the "Original" frame keeps the card's art unless there is a new picture – with one, it stays
        return next
      })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Bild konnte nicht gelesen werden')
    } finally {
      setPicBusy(false)
    }
  }, [])

  const useUrl = useCallback(
    async (url: string) => {
      setPicBusy(true)
      try {
        const blob = await blobFromUrl(url)
        await usePicture(blob, url.split('/').pop()?.split('?')[0] || 'Bild aus dem Web')
      } catch {
        toast.error('Bild konnte nicht geladen werden – viele Seiten erlauben das nicht. Speichere es und ziehe die Datei hierher.')
      } finally {
        setPicBusy(false)
      }
    },
    [usePicture],
  )

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const c = target.card ?? (existing ? await getCardById(existing.cardId) : target.cardId ? await getCardById(target.cardId) : await getCardByName(target.name ?? ''))
        if (!alive) return
        setCard(c)
        if (existing) {
          const { name, oracleName, showOracleName, artist, frame, color, transform, flavorText, face, rarity, footer, reminderText, setCode, setSymbol } = existing
          setSpecState({ name, oracleName, showOracleName, artist, frame, color, transform, flavorText, face, rarity, footer, reminderText, setCode, setSymbol })
          const src = await customSourceBlob(existing.id)
          if (!alive) return
          if (src) setPic({ picture: await pictureFromBlob(src), blob: src, kind: 'stored', label: 'Gespeichertes Bild' })
          else await loadDefaultArt(c, existing.face)
        } else {
          const s = defaultSpec(c)
          autoArtist.current = s.artist
          setSpecState(s)
          if (target.file) await usePicture(target.file)
          else await loadDefaultArt(c, 0)
        }
      } catch {
        if (alive) setError('Die Karte konnte nicht geladen werden.')
      }
    })()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // scan-based frames exist for normal cards (not for planeswalkers, sagas, …)
  const framedOk = card && spec ? framedSupported(card, spec.face) : true
  useEffect(() => {
    if (!framedOk && !frameTouched.current) setSpecState((s) => (s && (designOf(s.frame) === 'original' || s.frame === 'extended') ? { ...s, frame: 'fullart' } : s))
  }, [framedOk])

  // ------------------------------------------------------------ preview
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const job = useRef({ running: false, again: false })
  const [fontsVersion, setFontsVersion] = useState(0)
  const latest = useRef({ card, spec, pic })
  latest.current = { card, spec, pic }

  const draw = useCallback(async () => {
    if (job.current.running) {
      job.current.again = true
      return
    }
    job.current.running = true
    try {
      do {
        job.current.again = false
        const L = latest.current
        if (!L.card || !L.spec) break
        const out = await renderCustomCard({
          card: L.card,
          spec: L.spec,
          art: L.pic?.picture,
          artIsDefault: L.pic?.kind === 'default',
          width: PREVIEW_W,
        })
        const cv = canvasRef.current
        if (cv) {
          if (cv.width !== out.width || cv.height !== out.height) {
            cv.width = out.width
            cv.height = out.height
          }
          const ctx = cv.getContext('2d')!
          ctx.clearRect(0, 0, cv.width, cv.height)
          ctx.drawImage(out, 0, 0)
        }
      } while (job.current.again)
    } catch {
      /* preview errors are not fatal */
    } finally {
      job.current.running = false
    }
  }, [])
  useEffect(() => {
    void draw()
  }, [card, spec, pic, fontsVersion, draw])

  // ------------------------------------------------------------ gestures
  const stageRef = useRef<HTMLDivElement>(null)
  const stageSize = useElementSize(stageRef, [card, spec === null])
  const [guides, setGuides] = useState<Guides>(NO_GUIDES)
  // view zoom (Photoshop-like): the card is shown smaller when the picture reaches far beyond it
  const previewRef = useRef<HTMLDivElement>(null)
  const previewSize = useElementSize(previewRef, [card, spec === null])
  const [zoom, setZoom] = useState(1)
  const [dragging, setDragging] = useState(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  /** single-finger move: where it started (snapping works on the unsnapped position) */
  const moveStart = useRef<{ x: number; y: number; t: ArtTransform } | null>(null)
  const canTransform = !!pic && !!spec
  const stageCtx = (): StageCtx | null => {
    const L = latest.current
    if (!L.pic || !L.spec || !stageSize.w) return null
    const { w: iw, h: ih } = pictureSize(L.pic.picture)
    return { sw: stageSize.w, sh: stageSize.h, win: artWindow(L.spec.frame), iw, ih }
  }
  const windowPx = () => {
    const c = stageCtx()
    return c ? { w: c.sw * (c.win.x1 - c.win.x0), h: c.sh * (c.win.y1 - c.win.y0) } : { w: 1, h: 1 }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (!canTransform) return
    setDragging(true)
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moveStart.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, t: spec!.transform } : null
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev || !canTransform) return
    const pts = [...pointers.current.entries()]
    if (pts.length === 1) {
      const c = stageCtx()
      const st = moveStart.current ?? (moveStart.current = { x: e.clientX, y: e.clientY, t: latest.current.spec!.transform })
      if (c) {
        const g = geoOf(c, st.t)
        g.cx += (e.clientX - st.x) / zoom
        g.cy += (e.clientY - st.y) / zoom
        let cx = g.cx
        let cy = g.cy
        if (!(e.ctrlKey || e.metaKey)) {
          const sn = snapMove(c, g)
          cx = sn.cx
          cy = sn.cy
          setGuides(sn.guides)
        } else setGuides(NO_GUIDES)
        setTransform((t) => ({ ...t, ...centerToT(c, cx, cy) }))
      }
    } else if (pts.length >= 2) {
      moveStart.current = null
      const wp = windowPx()
      const w = wp.w * zoom
      const h = wp.h * zoom
      const other = pts.find(([id]) => id !== e.pointerId)![1]
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y)
      const d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y)
      const a0 = Math.atan2(prev.y - other.y, prev.x - other.x)
      const a1 = Math.atan2(e.clientY - other.y, e.clientX - other.x)
      const mx = (e.clientX - prev.x) / 2
      const my = (e.clientY - prev.y) / 2
      setTransform((t) => ({
        ...t,
        scale: clampScale(t.scale * (d0 > 0 ? d1 / d0 : 1)),
        rotate: normAngle(t.rotate + ((a1 - a0) * 180) / Math.PI),
        x: t.x + mx / w,
        y: t.y + my / h,
      }))
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (!pointers.current.size) setDragging(false)
    moveStart.current = null
    setGuides(NO_GUIDES)
  }

  // re-fit the view when the picture changes – never while dragging (the handle would jump away)
  useEffect(() => {
    if (dragging) return
    const c = stageCtx()
    if (!c || !spec || !previewSize.w) return setZoom(1)
    const pad = 16
    setZoom(fitZoom(c, spec.transform, previewSize.w - pad, previewSize.h - pad))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, spec?.transform, spec?.frame, pic, stageSize.w, stageSize.h, previewSize.w, previewSize.h])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!latest.current.pic) return
      e.preventDefault()
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))
      setTransform((t) => ({ ...t, scale: clampScale(t.scale * f) }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setTransform, card])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!canTransform) return
    const step = e.shiftKey ? 0.05 : 0.01
    const map: Record<string, (t: ArtTransform) => ArtTransform> = {
      ArrowLeft: (t) => ({ ...t, x: t.x - step }),
      ArrowRight: (t) => ({ ...t, x: t.x + step }),
      ArrowUp: (t) => ({ ...t, y: t.y - step }),
      ArrowDown: (t) => ({ ...t, y: t.y + step }),
      '+': (t) => ({ ...t, scale: clampScale(t.scale * 1.05) }),
      '=': (t) => ({ ...t, scale: clampScale(t.scale * 1.05) }),
      '-': (t) => ({ ...t, scale: clampScale(t.scale / 1.05) }),
      r: (t) => ({ ...t, rotate: normAngle(t.rotate + 90) }),
      '0': () => ({ ...DEFAULT_TRANSFORM }),
    }
    const fn = map[e.key]
    if (fn) {
      e.preventDefault()
      setTransform(fn)
    }
  }

  const fit = (mode: 'cover' | 'contain') => {
    if (!pic || !spec) return
    if (mode === 'cover') return setTransform((t) => ({ ...t, x: 0, y: 0, scale: 1 }))
    const { w: iw, h: ih } = pictureSize(pic.picture)
    const win = artWindow(spec.frame)
    const ww = (win.x1 - win.x0) * 63
    const wh = (win.y1 - win.y0) * 88
    const cover = Math.max(ww / iw, wh / ih)
    const contain = Math.min(ww / iw, wh / ih)
    setTransform((t) => ({ ...t, x: 0, y: 0, scale: contain / cover }))
  }

  // ------------------------------------------------------------ drop & paste
  const dragDepth = useRef(0)
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    dragDepth.current = 0
    setDragOver(false)
    const file = imageFromDataTransfer(e.dataTransfer)
    if (file) return void usePicture(file)
    const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')
    if (/^https?:\/\//.test(url.trim())) void useUrl(url.trim().split('\n')[0])
  }
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = imageFromDataTransfer(e.clipboardData)
      if (file) {
        e.preventDefault()
        void usePicture(file, 'Eingefügtes Bild')
        return
      }
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      const text = e.clipboardData?.getData('text/plain')?.trim()
      if (text && /^https?:\/\/\S+$/.test(text)) {
        e.preventDefault()
        void useUrl(text)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [usePicture, useUrl])

  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read()
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'))
        if (type) return void usePicture(await it.getType(type), 'Eingefügtes Bild')
      }
      toast.info('In der Zwischenablage ist kein Bild')
    } catch {
      toast.info('Drücke Strg+V (Mac: ⌘+V), um ein Bild einzufügen')
    }
  }

  // ------------------------------------------------------------ close / save
  const requestClose = useCallback(async () => {
    if (saving) return
    if (dirty.current && !(await confirmDialog({ title: 'Änderungen verwerfen?', text: 'Das Artwork wurde noch nicht gespeichert.', confirmLabel: 'Verwerfen' }))) return
    onClose()
  }, [onClose, saving])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=alertdialog]')) void requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [requestClose])

  const save = async (asCopy = false) => {
    if (!card || !spec) return
    setSaving(true)
    try {
      const full = await renderCustomCard({ card, spec, art: pic?.picture, artIsDefault: pic?.kind === 'default', width: 1500 })
      const render = await new Promise<Blob>((resolve, reject) => full.toBlob((b) => (b ? resolve(b) : reject(new Error('render'))), 'image/jpeg', 0.92))
      let source: Blob | null | undefined
      if (!pic || pic.kind === 'default') source = null
      else if (pic.kind === 'user' && pic.blob) source = await normaliseSource(pic.blob, pic.picture)
      else if (pic.kind === 'stored') source = asCopy || !existing ? pic.blob : undefined
      const oracleName = faceOf(card, spec.face).name
      const saved = await useCustomArts.getState().save(
        { ...spec, id: asCopy ? undefined : existing?.id, cardId: card.id, oracleId: card.oracle_id, oracleName, name: spec.name.trim() || oracleName, artist: spec.artist.trim() },
        { source, render },
      )
      const decks = useDecks.getState()
      let extra = 0
      if (target.deck && useInDeck) decks.setCustomArt(target.deck.deckId, target.deck.board, target.deck.printId, saved.id)
      if (everywhere) extra = decks.setCustomArtEverywhere({ oracleId: card.oracle_id, name: card.name }, saved.id)
      dirty.current = false
      toast.success(existing && !asCopy ? 'Artwork aktualisiert' : `Eigenes Artwork gespeichert${extra ? ` · in ${extra} Deck-Einträgen verwendet` : ''}`, {
        label: 'Alle Artworks',
        onClick: () => (window.location.hash = '#/artworks'),
      })
      onClose()
    } catch {
      toast.error('Speichern hat nicht geklappt')
    } finally {
      setSaving(false)
    }
  }

  // ------------------------------------------------------------ UI
  const fileRef = useRef<HTMLInputElement>(null)
  const [urlOpen, setUrlOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [artSearch, setArtSearch] = useState(false)
  const flavorMode: FlavorMode = spec?.flavorText == null ? 'card' : spec.flavorText === '' ? 'none' : 'custom'
  const resolvedColor = card && spec ? autoColor(card, spec.face) : 'A'
  const dpi = pic && spec && canTransform ? effectiveDpi(pic.picture, artWindow(spec.frame), spec.transform.scale) : null
  const officialImg = card ? cardImage(card, 'large', spec?.face ?? 0) : undefined
  const design = spec ? designOf(spec.frame) : 'original'
  const framed = design === 'original' || design === 'extended'

  return (
    <div
      className="fixed inset-0 z-[95] flex flex-col bg-bg/95 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Eigenes Artwork"
      onDragEnter={(e) => {
        if (!hasImageDrag(e.dataTransfer)) return
        e.preventDefault()
        dragDepth.current++
        setDragOver(true)
      }}
      onDragOver={(e) => {
        if (hasImageDrag(e.dataTransfer) || e.dataTransfer.types.includes('text/uri-list')) e.preventDefault()
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragOver(false)
      }}
      onDrop={onDrop}
    >
      {/* header */}
      <header className="flex items-center gap-3 border-b border-line px-4 py-3 md:px-6">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{existing ? 'Artwork bearbeiten' : 'Eigenes Artwork'}</h2>
          <p className="truncate text-xs text-muted">{card ? `${card.name} · ${card.set.toUpperCase()} #${card.collector_number}` : 'Karte wird geladen …'}</p>
        </div>
        <button
          type="button"
          className="hidden h-9 items-center gap-1.5 rounded-xl px-3 text-sm text-ink-2 ring-1 ring-line hover:bg-white/5 sm:flex"
          onPointerDown={() => setCompare(true)}
          onPointerUp={() => setCompare(false)}
          onPointerLeave={() => setCompare(false)}
          onKeyDown={(e) => e.key === ' ' && setCompare(true)}
          onKeyUp={() => setCompare(false)}
          title="Gedrückt halten, um die offizielle Karte zu sehen"
        >
          <Eye size={15} /> Original vergleichen
        </button>
        <button type="button" aria-label="Schließen" onClick={() => void requestClose()} className="grid h-10 w-10 place-items-center rounded-full text-ink-2 hover:bg-white/10">
          <X size={20} />
        </button>
      </header>

      {error ? (
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted">{error}</div>
      ) : !card || !spec ? (
        <div className="grid flex-1 place-items-center">
          <Spinner />
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,auto)_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_400px] md:grid-rows-1 lg:grid-cols-[340px_minmax(0,1fr)_380px]">
          {/* preview */}
          <div ref={previewRef} className="relative flex select-none items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_40%,rgba(255,255,255,.06),transparent_65%)] p-3 md:p-10 lg:order-2">
            <div
              ref={stageRef}
              tabIndex={0}
              onKeyDown={onKeyDown}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onDoubleClick={() => fit('cover')}
              style={{ transform: zoom < 1 ? `scale(${zoom})` : undefined, transition: dragging ? undefined : 'transform .18s ease-out' }}
              aria-label="Vorschau – ziehen zum Verschieben, Mausrad oder zwei Finger zum Zoomen und Drehen, Pfeiltasten zum Verschieben"
              className={clsx(
                'relative aspect-[63/88] h-[44dvh] max-w-full touch-none select-none rounded-[4.75%/3.5%] shadow-[0_30px_80px_-20px_rgba(0,0,0,.9)] outline-none ring-gold/60 focus-visible:ring-2 md:h-auto md:max-h-[calc(100dvh-220px)] md:w-[min(100%,calc((100dvh-220px)*63/88))]',
                canTransform ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
              )}
            >
              <canvas ref={canvasRef} className="relative z-10 h-full w-full rounded-[4.75%/3.5%]" />
              {canTransform && !compare && stageSize.w > 0 && (
                <TransformBox
                  stageRef={stageRef}
                  ctx={{ sw: stageSize.w, sh: stageSize.h, win: artWindow(spec.frame), iw: pictureSize(pic.picture).w, ih: pictureSize(pic.picture).h }}
                  transform={spec.transform}
                  picture={pic.picture}
                  guides={guides}
                  setGuides={setGuides}
                  onChange={(t) => setTransform(() => t)}
                  clampScale={clampScale}
                  onDragging={setDragging}
                />
              )}
              {compare && officialImg && <img src={officialImg} alt="Offizielle Karte" className="absolute inset-0 z-10 h-full w-full rounded-[4.75%/3.5%] object-cover" />}
              {picBusy && (
                <div className="absolute inset-0 z-30 grid place-items-center rounded-[4.75%/3.5%] bg-black/30">
                  <Spinner />
                </div>
              )}
            </div>
            {dragOver && (
              <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-3xl border-2 border-dashed border-gold bg-gold/10 text-lg font-semibold text-gold-2">
                <span className="flex items-center gap-2 rounded-full bg-bg/80 px-4 py-2">
                  <ImagePlus size={20} /> Bild loslassen
                </span>
              </div>
            )}
            <button
              type="button"
              className="absolute right-3 top-3 flex h-9 items-center gap-1.5 rounded-xl bg-surface-2/90 px-3 text-xs text-ink-2 ring-1 ring-line backdrop-blur sm:hidden"
              onPointerDown={() => setCompare(true)}
              onPointerUp={() => setCompare(false)}
              onPointerLeave={() => setCompare(false)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <Eye size={14} /> Original
            </button>
          </div>

          {/* controls: small screens one column (content first), wide screens design left / content right */}
          <div className="min-h-0 overflow-y-auto border-t border-line md:border-l md:border-t-0 lg:contents">
            <aside aria-label="Inhalt" className="lg:order-3 lg:min-h-0 lg:overflow-y-auto lg:border-l lg:border-line">
              <div className="space-y-6 p-4 md:p-5">
                <PanelTitle>Inhalt</PanelTitle>
              <Section title="Texte">
                {isDfc(card) && (
                  <div className="mb-3">
                    <Segmented
                      size="sm"
                      value={String(spec.face) as '0' | '1'}
                      onChange={(v) => {
                        const face = Number(v)
                        const d = defaultSpec(card, face)
                        setSpec({ face, name: d.name, oracleName: d.name })
                        if (!pic || pic.kind === 'default') void loadDefaultArt(card, face)
                      }}
                      options={[
                        { value: '0', label: 'Vorderseite' },
                        { value: '1', label: 'Rückseite' },
                      ]}
                    />
                  </div>
                )}
                <Label text="Name">
                  <div className="flex gap-2">
                    <TextInput value={spec.name} onChange={(e) => setSpec({ name: e.target.value })} placeholder={spec.oracleName} maxLength={60} className="h-10" />
                    {spec.name !== spec.oracleName && (
                      <Button className="h-10" variant="ghost" title="Offiziellen Namen verwenden" onClick={() => setSpec({ name: spec.oracleName })}>
                        <Undo2 size={15} />
                      </Button>
                    )}
                  </div>
                </Label>
                <div className={clsx(spec.name.trim() === spec.oracleName && 'pointer-events-none opacity-40')}>
                  <Toggle
                    checked={spec.showOracleName}
                    onChange={(v) => setSpec({ showOracleName: v })}
                    label="Offiziellen Namen darunter zeigen"
                    description={`Kleine Zeile „${spec.oracleName}“ unter dem Namen – wie bei Secret-Lair- und Universes-Beyond-Karten`}
                  />
                </div>
                <Label text="Artist">
                  <TextInput value={spec.artist} onChange={(e) => setSpec({ artist: e.target.value })} placeholder="Wer hat das Bild gemacht?" maxLength={60} className="h-10" />
                </Label>
                <Label text="Flavor-Text">
                  <div>
                    <Segmented
                      size="sm"
                      value={flavorMode}
                      onChange={(m) => setSpec({ flavorText: m === 'card' ? null : m === 'none' ? '' : (spec.flavorText || faceOf(card, spec.face).flavor || ' ') })}
                      options={[
                        { value: 'card', label: 'Von der Karte' },
                        { value: 'custom', label: 'Eigener' },
                        { value: 'none', label: 'Ohne' },
                      ]}
                    />
                    {flavorMode === 'custom' && (
                      <textarea
                        value={spec.flavorText ?? ''}
                        onChange={(e) => setSpec({ flavorText: e.target.value || ' ' })}
                        rows={3}
                        maxLength={240}
                        className="mt-2 w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-[16px] italic text-ink ring-1 ring-line outline-none placeholder:text-muted focus:ring-gold/50"
                        placeholder="Dein Flavor-Text …"
                      />
                    )}
                  </div>
                </Label>
                {hasReminder(faceOf(card, spec.face).oracle) && (
                  <Toggle
                    checked={spec.reminderText !== false}
                    onChange={(v) => setSpec({ reminderText: v ? undefined : false })}
                    label="Erklärungstexte zeigen"
                    description="Die Erklärungen in Klammern im Regeltext, z. B. was ein Food-Token ist"
                  />
                )}
              </Section>

              <Section title="Seltenheit & Set" hint="Das Set-Symbol steht am Ende der Typzeile, in der Farbe der Seltenheit. Eigene Symbole mit transparentem Hintergrund werden ebenfalls eingefärbt.">
                <div className="mb-3">
                  <Segmented
                    size="sm"
                    value={(spec.rarity ?? card.rarity) as Rarity}
                    onChange={(r) => setSpec({ rarity: r === card.rarity ? undefined : r })}
                    options={RARITIES.map((r) => ({ value: r, label: RARITY_LABEL[r] }))}
                  />
                </div>
                <SetSymbolPicker cardSet={card.set} setCode={spec.setCode} setSymbol={spec.setSymbol} onChange={(patch) => setSpec(patch)} />
              </Section>

              <Section title="Fußzeile">
                <Label text="Text unten rechts">
                  <TextInput value={spec.footer ?? DEFAULT_FOOTER} onChange={(e) => setSpec({ footer: e.target.value })} placeholder="leer = nichts" maxLength={48} className="h-10" />
                </Label>
              </Section>

              {target.deck && (
                <Section title="Verwenden">
                  <Toggle checked={useInDeck} onChange={setUseInDeck} label="In diesem Deck verwenden" description="Die Karte zeigt und druckt dann dein Artwork" />
                  <Toggle checked={everywhere} onChange={setEverywhere} label={`In allen Decks für ${card.name}`} description="Ersetzt das Bild dieser Karte in jedem deiner Decks" />
                </Section>
              )}
              {!target.deck && (
                <Section title="Verwenden">
                  <Toggle checked={everywhere} onChange={setEverywhere} label={`In allen Decks für ${card.name}`} description="Sonst findest du das Artwork unter Decks → Eigene Artworks und im Versionen-Dialog der Karte" />
                </Section>
              )}
              <p className="text-xs text-muted">Eigene Artworks werden nur auf diesem Gerät gespeichert. Mit „Alle exportieren“ auf der Artworks-Seite nimmst du sie auf ein anderes Gerät mit.</p>
              </div>
            </aside>
            <aside aria-label="Gestaltung" className="border-t border-line lg:order-1 lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-t-0">
              <div className="space-y-6 p-4 md:p-5">
                <PanelTitle>Gestaltung</PanelTitle>
              <Section title="Rahmen" hint={FRAME_HINT[spec.frame]}>
                <div className="grid grid-cols-4 gap-2">
                  {FRAMES.map((f) => {
                    const disabled = (f === 'original' || f === 'extended') && !framedOk
                    return (
                      <button
                        key={f}
                        type="button"
                        disabled={disabled}
                        title={disabled ? 'Für diesen Kartentyp (z. B. Planeswalker, Saga, Schlacht) gibt es nur Full Art' : FRAME_HINT[f]}
                        onClick={() => {
                          frameTouched.current = true
                          setSpec({ frame: f })
                        }}
                        className={clsx(
                          'flex flex-col items-center gap-1.5 rounded-xl p-2 text-xs transition disabled:opacity-35',
                          design === f ? 'bg-gold/15 text-gold-2 ring-1 ring-gold/50' : 'bg-surface-2 text-ink-2 ring-1 ring-line hover:text-ink',
                        )}
                      >
                        <FrameIcon frame={f} />
                        {FRAME_LABEL[f]}
                      </button>
                    )
                  })}
                </div>
              </Section>

              <Section
                title="Rahmenfarbe"
                hint={
                  !framed
                    ? 'Full Art hat keinen farbigen Rahmen.'
                    : spec.color === 'auto'
                      ? `Automatisch: ${COLOR_LABEL[resolvedColor]} – mit dem echten Scan dieser Karte`
                      : 'Der Rahmen kommt vom Scan einer offiziellen Karte in dieser Farbe; Texte und Symbole werden neu gesetzt.'
                }
              >
                <div className={clsx('flex flex-wrap gap-2', !framed && 'pointer-events-none opacity-40')}>
                  {COLORS.map((c) => {
                    const sw = FRAME_SWATCH[c === 'auto' ? resolvedColor : c]
                    return (
                      <button
                        key={c}
                        type="button"
                        title={c === 'auto' ? `Automatisch (${COLOR_LABEL[resolvedColor]})` : COLOR_LABEL[c]}
                        aria-label={COLOR_LABEL[c]}
                        aria-pressed={spec.color === c}
                        onClick={() => setSpec({ color: c })}
                        className={clsx('relative grid h-9 place-items-center rounded-full text-[11px] font-semibold ring-2 transition', c === 'auto' ? 'px-3' : 'w-9', spec.color === c ? 'ring-gold' : 'ring-transparent hover:ring-white/30')}
                        style={{ background: c === 'M' ? 'linear-gradient(135deg,#f0d77c,#b8902e)' : sw, color: ['B', 'U', 'R', 'G'].includes(c === 'auto' ? resolvedColor : c) ? '#fff' : '#1a1712' }}
                      >
                        {c === 'auto' ? 'Auto' : spec.color === c ? <Check size={15} /> : null}
                      </button>
                    )
                  })}
                </div>
              </Section>

              <Section title="Bild">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void usePicture(f)
                    e.target.value = ''
                  }}
                />
                {pic && pic.kind !== 'default' ? (
                  <div className="flex items-center gap-3 rounded-xl bg-surface-2 p-2.5 ring-1 ring-line">
                    <PicThumb pic={pic} />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="truncate font-medium text-ink">{pic.label}</div>
                      <div className="text-muted">
                        {pictureSize(pic.picture).w} × {pictureSize(pic.picture).h} px{dpi ? ` · ca. ${dpi} dpi im Druck` : ''}
                      </div>
                      {dpi !== null && dpi < 220 && (
                        <div className="mt-0.5 flex items-center gap-1 text-gold-2">
                          <AlertTriangle size={12} /> Geringe Auflösung – im Druck evtl. unscharf
                        </div>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Wieder das Artwork der Karte verwenden"
                      onClick={() => {
                        dirty.current = true
                        void loadDefaultArt(card, spec.face)
                        setSpec({ transform: { ...DEFAULT_TRANSFORM } })
                      }}
                    >
                      <Undo2 size={15} />
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className={clsx('flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition', dragOver ? 'border-gold bg-gold/10' : 'border-line-strong hover:border-gold/60 hover:bg-white/[.03]')}
                  >
                    <ImagePlus size={26} className="text-gold" />
                    <span className="text-sm font-medium">Bild hierher ziehen oder auswählen</span>
                    <span className="text-xs text-muted">Auch Einfügen mit Strg+V (⌘+V) oder ein Bild-Link funktioniert</span>
                  </button>
                )}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button size="sm" icon={<Upload size={14} />} onClick={() => fileRef.current?.click()}>
                    {pic && pic.kind !== 'default' ? 'Anderes Bild' : 'Datei wählen'}
                  </Button>
                  <Button size="sm" icon={<ClipboardPaste size={14} />} onClick={() => void pasteFromClipboard()}>
                    Einfügen
                  </Button>
                  <Button size="sm" icon={<Link2 size={14} />} onClick={() => setUrlOpen((v) => !v)} variant={urlOpen ? 'outline' : 'secondary'}>
                    Von URL
                  </Button>
                  <Button size="sm" icon={<Search size={14} />} onClick={() => setArtSearch((v) => !v)} variant={artSearch ? 'outline' : 'secondary'}>
                    Artwork einer Karte
                  </Button>
                </div>
                {urlOpen && (
                  <form
                    className="mt-2 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (url.trim()) void useUrl(url.trim())
                    }}
                  >
                    <TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… (Bild-Adresse)" className="h-10" autoFocus />
                    <Button type="submit" className="h-10" loading={picBusy}>
                      Laden
                    </Button>
                  </form>
                )}
                {artSearch && (
                  <ArtSearch
                    initial={card.name}
                    onPick={(c) => {
                      const u = cardImage(c, 'art_crop')
                      if (!u) return
                      setArtSearch(false)
                      setPicBusy(true)
                      void blobFromUrl(u)
                        .then((b) => usePicture(b, `Artwork: ${c.name} (${c.set.toUpperCase()})`, c.artist ?? ''))
                        .catch(() => toast.error('Artwork konnte nicht geladen werden'))
                        .finally(() => setPicBusy(false))
                    }}
                  />
                )}
              </Section>

              {canTransform && (
                <Section title="Ausrichten" hint="Im Bild ziehen zum Verschieben · Ecken und Kanten des blauen Rahmens zum Skalieren (Alt = von der Mitte) · runder Anfasser oder knapp außerhalb einer Ecke zum Drehen (Shift = 15°) · rastet an Kartenrand, Bildfenster und Mitte ein (Strg/⌘ hält das Einrasten aus) · Doppelklick füllt das Fenster">
                  <Slider
                    label="Zoom"
                    value={Math.log(spec.transform.scale)}
                    min={Math.log(0.2)}
                    max={Math.log(6)}
                    step={0.005}
                    display={`${Math.round(spec.transform.scale * 100)} %`}
                    onChange={(v) => setTransform((t) => ({ ...t, scale: clampScale(Math.exp(v)) }))}
                  />
                  <Slider
                    label="Drehen"
                    value={spec.transform.rotate}
                    min={-180}
                    max={180}
                    step={0.5}
                    display={`${Math.round(spec.transform.rotate * 10) / 10}°`}
                    onChange={(v) => setTransform((t) => ({ ...t, rotate: Math.abs(v) < 2 ? 0 : v }))}
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" icon={<RotateCcw size={14} />} onClick={() => setTransform((t) => ({ ...t, rotate: normAngle(t.rotate - 90) }))} aria-label="90° nach links drehen" />
                    <Button size="sm" icon={<RotateCw size={14} />} onClick={() => setTransform((t) => ({ ...t, rotate: normAngle(t.rotate + 90) }))} aria-label="90° nach rechts drehen" />
                    <Button size="sm" icon={<FlipHorizontal2 size={14} />} variant={spec.transform.flipX ? 'outline' : 'secondary'} onClick={() => setTransform((t) => ({ ...t, flipX: !t.flipX }))}>
                      Spiegeln
                    </Button>
                    <Button size="sm" icon={<Maximize size={14} />} onClick={() => fit('cover')}>
                      Füllen
                    </Button>
                    <Button size="sm" icon={<Minimize size={14} />} onClick={() => fit('contain')}>
                      Ganz zeigen
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setTransform(() => ({ ...DEFAULT_TRANSFORM }))}>
                      Zurücksetzen
                    </Button>
                  </div>
                </Section>
              )}

              <FontsSection onChange={() => setFontsVersion((v) => v + 1)} />
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* footer */}
      <footer className="safe-bottom flex items-center justify-end gap-2 border-t border-line px-4 py-3 md:px-6">
        <Button variant="ghost" onClick={() => void requestClose()} disabled={saving}>
          Abbrechen
        </Button>
        {existing && (
          <Button icon={<Copy size={15} />} onClick={() => void save(true)} disabled={!card || saving}>
            Als Kopie
          </Button>
        )}
        <Button variant="primary" icon={<Check size={16} />} onClick={() => void save()} loading={saving} disabled={!card || !spec}>
          Speichern
        </Button>
      </footer>
    </div>
  )
}

// ------------------------------------------------------------------ small parts

function clampScale(s: number) {
  return Math.min(8, Math.max(0.1, s))
}
function normAngle(a: number) {
  let x = ((a + 180) % 360 + 360) % 360 - 180
  if (Math.abs(x) < 0.01) x = 0
  return Math.round(x * 10) / 10
}

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{title}</h3>
      {children}
      {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
    </section>
  )
}

function PanelTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-sm font-semibold text-ink">{children}</h2>
}

function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-sm font-medium">{text}</span>
      {children}
    </label>
  )
}

function Slider({ label, value, min, max, step, display, onChange }: { label: string; value: number; min: number; max: number; step: number; display: string; onChange: (v: number) => void }) {
  return (
    <label className="mb-2 flex items-center gap-3 text-sm">
      <span className="w-14 shrink-0 text-ink-2">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-[var(--color-gold)]" aria-label={label} />
      <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted">{display}</span>
    </label>
  )
}

function PicThumb({ pic }: { pic: Pic }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const { w, h } = pictureSize(pic.picture)
    const s = Math.max(56 / w, 56 / h)
    c.width = 56
    c.height = 56
    const ctx = c.getContext('2d')!
    ctx.drawImage(pic.picture, (56 - w * s) / 2, (56 - h * s) / 2, w * s, h * s)
  }, [pic])
  return <canvas ref={ref} className="h-14 w-14 shrink-0 rounded-lg ring-1 ring-line" />
}

/** Own copies of the official card fonts (optional, stay on this device). */
function FontsSection({ onChange }: { onChange: () => void }) {
  const [names, setNames] = useState<Partial<Record<UserFontSlot, string>>>({})
  const [open, setOpen] = useState(false)
  useEffect(() => {
    void userFontNames().then((n) => {
      setNames(n)
      if (Object.keys(n).length) setOpen(true)
    })
  }, [])
  const [linkSlot, setLinkSlot] = useState<UserFontSlot | null>(null)
  const [link, setLink] = useState('')
  const [linkBusy, setLinkBusy] = useState(false)
  const fromLink = async (slot: UserFontSlot) => {
    if (!link.trim()) return
    setLinkBusy(true)
    try {
      const name = await setUserFontFromUrl(slot, link)
      setNames(await userFontNames())
      onChange()
      setLinkSlot(null)
      setLink('')
      toast.success(`Schrift „${name}“ wird verwendet`)
    } catch (e) {
      const msg = e instanceof Error && e.message && !/fetch|network|FontFace|load/i.test(e.message) ? e.message : 'Unter dem Link wurde keine nutzbare Schrift gefunden (die Seite muss den Abruf erlauben)'
      toast.error(msg)
    } finally {
      setLinkBusy(false)
    }
  }
  const pick = async (slot: UserFontSlot, file: File | null) => {
    try {
      await setUserFont(slot, file)
      setNames(await userFontNames())
      onChange()
      if (file) toast.success(`Schrift „${file.name}“ wird verwendet`)
    } catch {
      toast.error('Das ist keine gültige Schriftdatei (TTF, OTF, WOFF oder WOFF2)')
    }
  }
  return (
    <Section
      title="Schriften"
      hint="Die offiziellen Magic-Schriften (Beleren, MPlantin) sind lizenziert und werden nicht mitgeliefert. Wir setzen die Texte mit sehr ähnlichen freien Schriften in den Original-Größen und -Positionen. Du kannst eigene Schriften als Datei oder per Link (Schriftdatei oder CSS mit @font-face) hinzufügen – sie werden nur auf diesem Gerät gespeichert. Für die Rechte an einer Schrift bist du selbst verantwortlich."
    >
      {!open ? (
        <Button variant="ghost" icon={<Type size={15} />} onClick={() => setOpen(true)}>
          Eigene Schriftdateien hinzufügen
        </Button>
      ) : (
        <div className="space-y-2">
          {(Object.keys(SLOT_LABEL) as UserFontSlot[]).map((slot) => (
            <div key={slot} className="rounded-xl bg-surface-2 px-3 py-2 ring-1 ring-line">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-ink-2">{SLOT_LABEL[slot]}</div>
                <div className="truncate text-sm text-ink">{names[slot] ?? <span className="text-muted">Standard (frei)</span>}</div>
              </div>
              <label className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs text-gold-2 ring-1 ring-gold/40 hover:bg-gold/10">
                Datei
                <input
                  type="file"
                  accept=".ttf,.otf,.woff,.woff2,font/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void pick(slot, f)
                  }}
                />
              </label>
              <button
                type="button"
                className={clsx('rounded-lg px-2.5 py-1.5 text-xs ring-1', linkSlot === slot ? 'bg-gold/15 text-gold-2 ring-gold/60' : 'text-gold-2 ring-gold/40 hover:bg-gold/10')}
                onClick={() => {
                  setLinkSlot(linkSlot === slot ? null : slot)
                  setLink('')
                }}
              >
                Link
              </button>
              {names[slot] && (
                <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:text-ink" aria-label="Schrift entfernen" onClick={() => void pick(slot, null)}>
                  <X size={15} />
                </button>
              )}
            </div>
            {linkSlot === slot && (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void fromLink(slot)
                }}
              >
                <input
                  autoFocus
                  type="url"
                  inputMode="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://… (.woff, .ttf, .otf oder .css)"
                  className="min-w-0 flex-1 rounded-lg bg-surface px-2.5 py-1.5 text-sm ring-1 ring-line outline-none focus:ring-gold/60"
                />
                <Button size="sm" variant="primary" loading={linkBusy} disabled={!link.trim()} type="submit">
                  Laden
                </Button>
              </form>
            )}
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

/** Tiny schematic of a frame design. */
function FrameIcon({ frame }: { frame: FrameStyle }) {
  const d = designOf(frame)
  const art = artWindow(frame)
  const full = d === 'fullart' || d === 'textless'
  return (
    <svg viewBox="0 0 63 88" className="h-12 w-auto" aria-hidden="true">
      <rect x="0" y="0" width="63" height="88" rx="3" fill="#0c0b0b" />
      {d === 'original' && <rect x="2.4" y="2.4" width="58.2" height="80" rx="1.5" fill="currentColor" opacity=".35" />}
      {d === 'extended' && <rect x="2.4" y="48" width="58.2" height="34.4" fill="currentColor" opacity=".35" />}
      <rect x={art.x0 * 63} y={art.y0 * 88} width={(art.x1 - art.x0) * 63} height={(art.y1 - art.y0) * 88} rx={full ? 3 : 0} fill="url(#mf-fi-o)" />
      {full ? (
        <>
          <rect x="5" y="5" width="30" height="3.4" rx="1.2" fill="#fff" />
          <rect x="5" y="10" width="20" height="2" rx="1" fill="#fff" opacity=".85" />
          <rect x={5} y={d === 'textless' ? 75 : 56} width="34" height="2.8" rx="1" fill="#fff" />
          {d === 'fullart' && [61, 65, 69, 73].map((y) => <rect key={y} x="5" y={y} width={y === 73 ? 28 : 50} height="1.8" rx=".9" fill="#fff" opacity=".8" />)}
          <rect x="0" y="81" width="63" height="7" fill="#0c0b0b" />
        </>
      ) : (
        <>
          <rect x="3.5" y="4" width="56" height="5" rx="2.5" fill="#e9e4d6" />
          <rect x="3.5" y="49" width="56" height="4.5" rx="2.2" fill="#e9e4d6" />
          <rect x="5" y="55" width="53" height="26" fill="#e9e4d6" opacity=".9" />
        </>
      )}
      <defs>
        <linearGradient id="mf-fi-o" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#5b7a8f" />
          <stop offset="1" stopColor="#2a3a2c" />
        </linearGradient>
      </defs>
    </svg>
  )
}

/** Pick the art of any printing (Scryfall art crops) as picture. */
function ArtSearch({ initial, onPick }: { initial: string; onPick: (c: ScryfallCard) => void }) {
  const [q, setQ] = useState(initial)
  const [list, setList] = useState<ScryfallCard[] | null>(null)
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (query: string) => {
    if (!query.trim()) return
    setBusy(true)
    try {
      const r = await searchCards(query.includes(':') ? query : `"${query.trim()}"`, { unique: 'art', order: 'released', dir: 'desc' })
      setList(r.data.filter((c) => cardImage(c, 'art_crop')).slice(0, 30))
    } catch {
      setList([])
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    void run(initial)
  }, [initial, run])
  return (
    <div className="mt-3 rounded-xl bg-surface-2 p-2.5 ring-1 ring-line">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void run(q)
        }}
      >
        <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kartenname oder Scryfall-Suche" className="h-9 text-sm" />
        <Button type="submit" size="sm" className="h-9" loading={busy}>
          Suchen
        </Button>
      </form>
      <p className="mt-1.5 text-[11px] text-muted">Alle Artworks einer Karte – auch von anderen Karten (z. B. „a:Seb McKinnon“ für einen Artist).</p>
      <div className="mt-2 grid max-h-64 grid-cols-3 gap-1.5 overflow-y-auto">
        {list?.map((c) => (
          <button key={c.id} type="button" onClick={() => onPick(c)} className="group relative overflow-hidden rounded-md ring-1 ring-line hover:ring-gold" title={`${c.name} · ${c.set_name} · ${c.artist ?? ''}`}>
            <img src={cardImage(c, 'art_crop')} alt={c.name} loading="lazy" className="aspect-[4/3] w-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-1 text-[10px] text-white/90">{c.artist}</span>
          </button>
        ))}
        {list && !list.length && !busy && <div className="col-span-3 p-3 text-center text-xs text-muted">Nichts gefunden</div>}
      </div>
    </div>
  )
}

/** Read an own set symbol: SVG stays SVG, other pictures are downscaled to ≤ 256 px PNG. */
async function symbolDataUrl(file: File): Promise<string> {
  if (file.size > 3_000_000) throw new Error('Die Datei ist zu groß (max. 3 MB)')
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    const text = await file.text()
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`
  }
  const pic = await pictureFromBlob(file)
  const { w, h } = pictureSize(pic)
  const k = Math.min(1, 256 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k))
  c.height = Math.max(1, Math.round(h * k))
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(pic, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}

let setsPromise: Promise<ScryfallSet[]> | null = null

/** Set symbol: the card's own, the symbol of any other set, or an own picture. */
function SetSymbolPicker({ cardSet, setCode, setSymbol, onChange }: { cardSet: string; setCode?: string; setSymbol?: string; onChange: (p: { setCode?: string; setSymbol?: string }) => void }) {
  const mode: 'card' | 'set' | 'own' = setSymbol ? 'own' : setCode && setCode !== cardSet ? 'set' : 'card'
  const [open, setOpen] = useState<'set' | 'own' | null>(null)
  const shown = open ?? (mode === 'card' ? null : mode)
  const [sets, setSets] = useState<ScryfallSet[] | null>(null)
  const [q, setQ] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (shown !== 'set' || sets) return
    setsPromise ??= getSets().catch(() => {
      setsPromise = null
      return []
    })
    void setsPromise.then(setSets)
  }, [shown, sets])
  const list = useMemo(() => {
    if (!sets) return []
    const needle = q.trim().toLowerCase()
    const seen = new Set<string>()
    return sets
      .filter((x) => !x.digital && x.icon_svg_uri && (!needle || x.code.includes(needle) || x.name.toLowerCase().includes(needle)))
      .filter((x) => {
        // many sets share one icon (tokens, promos): show each icon once unless searching
        const icon = x.icon_svg_uri.split('?')[0]
        if (needle) return true
        if (seen.has(icon)) return false
        seen.add(icon)
        return true
      })
      .slice(0, 60)
  }, [sets, q])
  const current = setSymbol ?? setIconUrl(setCode || cardSet)
  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/90 ring-1 ring-line">
          <img src={current} alt="Set-Symbol" className="max-h-8 max-w-9 object-contain" />
        </div>
        <Segmented
          size="sm"
          value={shown ?? 'card'}
          onChange={(m) => {
            if (m === 'card') {
              setOpen(null)
              onChange({ setCode: undefined, setSymbol: undefined })
            } else setOpen(m)
            if (m === 'own' && !setSymbol) fileRef.current?.click()
          }}
          options={[
            { value: 'card', label: 'Der Karte' },
            { value: 'set', label: 'Anderes Set' },
            { value: 'own', label: 'Eigenes' },
          ]}
        />
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,.svg"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          symbolDataUrl(f)
            .then((url) => onChange({ setSymbol: url }))
            .catch((err) => toast.error(err instanceof Error ? err.message : 'Bild konnte nicht gelesen werden'))
        }}
      />
      {shown === 'own' && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" icon={<Upload size={14} />} onClick={() => fileRef.current?.click()}>
            {setSymbol ? 'Anderes Symbol' : 'Symbol hochladen'}
          </Button>
          {setSymbol && (
            <Button size="sm" variant="ghost" onClick={() => onChange({ setSymbol: undefined })}>
              Entfernen
            </Button>
          )}
        </div>
      )}
      {shown === 'set' && (
        <div className="mt-2 rounded-xl bg-surface-2 p-2.5 ring-1 ring-line">
          <TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Set suchen (Name oder Kürzel)" className="h-9 text-sm" />
          <div className="mt-2 grid max-h-56 grid-cols-6 gap-1.5 overflow-y-auto">
            {!sets && (
              <div className="col-span-6 grid place-items-center p-3">
                <Spinner />
              </div>
            )}
            {list.map((x) => (
              <button
                key={x.code}
                type="button"
                title={`${x.name} (${x.code.toUpperCase()})`}
                onClick={() => onChange({ setCode: x.code, setSymbol: undefined })}
                className={clsx('grid aspect-square place-items-center rounded-lg bg-white/90 p-1.5 ring-2 transition', setCode === x.code && !setSymbol ? 'ring-gold' : 'ring-transparent hover:ring-gold/50')}
              >
                <img src={x.icon_svg_uri} alt={x.name} loading="lazy" className="max-h-full max-w-full object-contain" />
              </button>
            ))}
            {sets && !list.length && <div className="col-span-6 p-3 text-center text-xs text-muted">Kein Set gefunden</div>}
          </div>
        </div>
      )}
    </div>
  )
}

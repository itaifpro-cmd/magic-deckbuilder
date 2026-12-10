import { clsx } from 'clsx'
import { RARITY_COLOR, setIconUrl } from '@/lib/scryfall'
import { useEffect } from 'react'
import { ensureSetIcons, knownSetIcon, useSetIconsReady } from '@/lib/setIcons'

/**
 * Set symbol rendered as CSS mask so it can be tinted by rarity (like on real cards).
 */
export function SetIcon({
  code,
  rarity = 'common',
  size = 18,
  className,
  title,
  src,
}: {
  code: string
  rarity?: string
  size?: number
  className?: string
  title?: string
  /** explicit svg url (Scryfall icon_svg_uri) */
  src?: string
}) {
  // child sets (promos, Secret Lair, …) often share another set's icon file – resolve via the cached set list
  const ready = useSetIconsReady()
  useEffect(() => {
    if (!src) void ensureSetIcons()
  }, [src])
  const url = src ?? knownSetIcon(code) ?? (ready ? setIconUrl(code) : undefined)
  const bg = RARITY_COLOR[rarity] ?? RARITY_COLOR.common
  return (
    <span
      role="img"
      aria-label={title ?? code.toUpperCase()}
      title={title ?? code.toUpperCase()}
      className={clsx('inline-block shrink-0 align-middle drop-shadow-[0_1px_1px_rgba(0,0,0,.6)]', className)}
      style={{
        width: size,
        height: size,
        background: bg,
        WebkitMaskImage: url ? `url("${url}")` : undefined,
        maskImage: url ? `url("${url}")` : undefined,
        opacity: url ? undefined : 0,
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
      }}
    />
  )
}

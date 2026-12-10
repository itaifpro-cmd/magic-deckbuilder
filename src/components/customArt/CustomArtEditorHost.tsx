import { lazy, Suspense, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Spinner } from '@/components/ui/controls'
import { useCustomArtEditor } from './editorStore'

const CustomArtEditor = lazy(() => import('./CustomArtEditor'))

/** Mounted once in App; the editor itself (and the card font) loads on first use. */
export function CustomArtEditorHost() {
  const target = useCustomArtEditor((s) => s.target)
  const close = useCustomArtEditor((s) => s.close)
  useEffect(() => {
    if (!target) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [target])
  if (!target) return null
  return createPortal(
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[95] grid place-items-center bg-bg/90">
          <Spinner />
        </div>
      }
    >
      <CustomArtEditor key={target.artId ?? target.cardId ?? target.name ?? 'new'} target={target} onClose={close} />
    </Suspense>,
    document.body,
  )
}

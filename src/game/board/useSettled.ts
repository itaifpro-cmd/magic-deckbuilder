import { useEffect, useState } from 'react'

/**
 * True once `flag` has stayed true for `ms`; false at once when it turns false. Forge sends a new prompt in
 * pieces (text, buttons, selection), so a question can show for a moment that is none – while passing on
 * our own, only a question that stays counts.
 */
export function useSettled(flag: boolean, ms = 500): boolean {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!flag) {
      setSettled(false)
      return
    }
    const t = window.setTimeout(() => setSettled(true), ms)
    return () => window.clearTimeout(t)
  }, [flag, ms])
  return flag && settled
}

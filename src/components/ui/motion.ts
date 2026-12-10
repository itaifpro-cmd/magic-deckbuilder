import type { Variants } from 'motion/react'

/** Small, fast staggered entrance – cap the stagger so long lists don't feel slow. */
export const listVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.025, delayChildren: 0.02 } },
}

export const itemVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: [0.2, 0.7, 0.2, 1] } },
}

/** For grids: only the first N items animate in, later ones appear instantly. */
export function gridItem(i: number): { initial: false | 'hidden'; animate: 'show' } {
  return { initial: i < 24 ? 'hidden' : false, animate: 'show' }
}

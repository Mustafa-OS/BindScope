import type { ReactNode } from 'react'
import { motion, useIsPresent, usePresenceData, useReducedMotion } from 'motion/react'

/** Overlap stages while removing the departing page from focus and layout. */
export function StageTransition({ children }: { children: ReactNode }) {
  const present = useIsPresent()
  const direction = (usePresenceData() as number | undefined) ?? 1
  const reducedMotion = useReducedMotion()
  return <motion.div
    className={`route-content ${present ? '' : 'route-leaving'}`}
    inert={!present}
    aria-hidden={!present || undefined}
    initial={{ opacity: 0, y: reducedMotion ? 0 : 12 * direction }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: reducedMotion ? 0 : -6 * direction }}
    transition={{ duration: reducedMotion ? .1 : .34, ease: [.22, 1, .36, 1] }}
  >{children}</motion.div>
}

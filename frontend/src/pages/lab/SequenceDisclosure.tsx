import { useId, useRef, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ChevronDown } from 'lucide-react'
import './sequence-disclosure.css'

/** Native disclosure semantics, with the closing content kept open until its
 * height animation finishes. Sequence text stays mounted for selection/export. */
export function SequenceDisclosure({ className, label, meta, children }: {
  className: string; label: string; meta?: ReactNode; children: ReactNode
}) {
  const id = useId()
  const reducedMotion = useReducedMotion()
  const [expanded, setExpanded] = useState(false)
  const [visible, setVisible] = useState(false)
  const desiredOpen = useRef(false)

  function toggle() {
    const next = !desiredOpen.current
    desiredOpen.current = next
    if (next) setVisible(true)
    setExpanded(next)
    if (reducedMotion && !next) setVisible(false)
  }

  return <details className={`${className} sequence-disclosure`} open={visible}>
    <summary aria-expanded={expanded} aria-controls={id} onClick={event => { event.preventDefault(); toggle() }}>
      <span>{label}</span><ChevronDown size={15} aria-hidden="true" style={{ rotate: expanded ? '180deg' : '0deg', transition: reducedMotion ? 'none' : 'rotate .28s ease' }} />{meta != null && <small>{meta}</small>}
    </summary>
    <motion.div id={id} className="sequence-disclosure-content" aria-hidden={!expanded} inert={!expanded}
      initial={false} animate={{ height: expanded ? 'auto' : 0, opacity: expanded ? 1 : 0 }}
      transition={{ duration: reducedMotion ? 0 : .28, ease: [.22, 1, .36, 1] }}
      onAnimationComplete={() => { if (!desiredOpen.current) setVisible(false) }}>
      {children}
    </motion.div>
  </details>
}

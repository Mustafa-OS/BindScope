import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react'
import { ArrowUpRight, X } from 'lucide-react'
import { StageIcon } from './StageIcon'
import { stages, type View } from '../model'
import { stageIdentities, stageIdentityForView, type StageIdentity } from '../stageIdentity'
import './stage-timeline.css'

const stageStyle = (stage: StageIdentity) => ({ '--stage-color': stage.color } as CSSProperties)
const ease = [.22, 1, .36, 1] as const

interface Props {
  view: View
  projectName: string
  isNewProject: boolean
  onNavigate: (view: View) => void
}

export function StageTimeline({ view, projectName, isNewProject, onNavigate }: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const pendingNavigation = useRef<View | null>(null)
  const [anchor, setAnchor] = useState({ top: 0, right: 0 })
  const [name, number] = stages[view]
  const current = stageIdentityForView(view) ?? stageIdentities[0]

  useEffect(() => {
    const close = () => { pendingNavigation.current = null; setOpen(false) }
    window.addEventListener('hashchange', close)
    return () => window.removeEventListener('hashchange', close)
  }, [])

  function position() {
    const box = trigger.current?.getBoundingClientRect()
    if (box) setAnchor({ top: box.bottom + 12, right: Math.max(16, window.innerWidth - box.right) })
  }

  useEffect(() => {
    if (!open) return
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [open])

  function close(target?: View) {
    if (!open) return
    // Keep the current view in place until the last row has folded away.
    pendingNavigation.current = target && stages[target][1] !== number ? target : null
    setOpen(false)
  }

  return <>
    <button ref={trigger} type="button" className="stage-indicator stage-timeline-trigger" style={stageStyle(current)} aria-label={`Open project timeline, ${name}, stage ${number} of 7`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? 'project-timeline' : undefined} title="View project timeline" onBlur={event => { delete event.currentTarget.dataset.pointerFocus }} onKeyDownCapture={event => { delete event.currentTarget.dataset.pointerFocus }} onClick={() => { position(); setOpen(true) }}>
      <StageIcon view={view} size={30} />
      <span>{name}</span><span className="stage-track" aria-hidden="true">{stageIdentities.map((stage, index) => <i key={stage.view} style={stageStyle(stage)} className={index + 1 < number ? 'is-done' : index + 1 === number ? 'is-current' : ''} />)}</span>
    </button>
    <AnimatePresence onExitComplete={() => {
      const target = pendingNavigation.current
      pendingNavigation.current = null
      if (target) onNavigate(target)
    }}>{open && <TimelineDialog anchor={anchor} currentStage={number} projectName={projectName} isNewProject={isNewProject} onClose={() => close()} onRestoreFocus={keyboard => {
      const button = trigger.current
      if (!button) return
      if (keyboard) delete button.dataset.pointerFocus
      else button.dataset.pointerFocus = ''
      button.focus({ preventScroll: true })
    }} onSelect={close} />}</AnimatePresence>
  </>
}

function TimelineDialog({ anchor, currentStage, projectName, isNewProject, onClose, onRestoreFocus, onSelect }: {
  anchor: { top: number; right: number }; currentStage: number; projectName: string; isNewProject: boolean; onClose: () => void; onRestoreFocus: (keyboard: boolean) => void; onSelect: (view: View) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const currentButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(onRestoreFocus)
  const keyboardFocus = useRef(false)
  const present = useIsPresent()
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    currentButton.current?.focus({ preventScroll: true })
    keyboardFocus.current = currentButton.current?.matches(':focus-visible') ?? false
    return () => { element?.close(); restoreFocus.current(keyboardFocus.current) }
  }, [])

  function containFocus(event: KeyboardEvent<HTMLDialogElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (event.key === 'Tab') {
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const steps = buttons.filter(button => button.classList.contains('stage-timeline-step'))
      const current = steps.indexOf(document.activeElement as HTMLButtonElement)
      const next = current < 0 ? (event.key === 'ArrowDown' ? 0 : steps.length - 1) : (current + (event.key === 'ArrowDown' ? 1 : steps.length - 1)) % steps.length
      steps[next]?.focus()
    }
  }

  const exitDuration = reducedMotion ? .01 : .18
  const lastExit = reducedMotion ? 0 : (stageIdentities.length - 1) * .038

  return createPortal(<motion.dialog ref={dialog} id="project-timeline" className={`stage-timeline-dialog ${present ? '' : 'stage-timeline-closing'}`} style={{ '--timeline-top': `${anchor.top}px`, '--timeline-right': `${anchor.right}px` } as CSSProperties} aria-label={`Project stages for ${projectName}`} aria-modal="true" aria-hidden={!present || undefined} inert={!present} onPointerDown={event => {
    keyboardFocus.current = false
    // Dismissal clicks should not focus or select the transparent dialog surface.
    if (!(event.target as Element).closest('button')) event.preventDefault()
  }} onKeyDown={event => { keyboardFocus.current = true; containFocus(event) }} onCancel={event => { event.preventDefault(); onClose() }} onClick={onClose}>
    <section className="stage-timeline-panel" style={{ '--timeline-top': `${anchor.top}px`, top: anchor.top, right: anchor.right } as CSSProperties}>
      <motion.button type="button" className="icon-button stage-timeline-close" aria-label="Close timeline" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { delay: lastExit, duration: exitDuration } }} transition={{ duration: reducedMotion ? .01 : .24 }}><X size={16} /></motion.button>
      <nav aria-label="Project stages"><ol className="stage-timeline-list">{stageIdentities.map((stage, index) => {
        const number = index + 1
        const active = number === currentStage
        return <motion.li key={stage.view} style={stageStyle(stage)} className={`${active ? 'is-current' : ''} ${number < currentStage ? 'is-done' : ''}`}
          initial={{ opacity: 0, y: reducedMotion ? 0 : -18, filter: reducedMotion ? 'none' : 'blur(5px)' }}
          animate={{ opacity: 1, y: 0, filter: reducedMotion ? 'none' : 'blur(0px)', transition: { delay: reducedMotion ? 0 : .025 + index * .055, duration: reducedMotion ? .01 : .34, ease } }}
          exit={{ opacity: 0, y: reducedMotion ? 0 : -14, filter: reducedMotion ? 'none' : 'blur(5px)', transition: { delay: reducedMotion ? 0 : (stageIdentities.length - 1 - index) * .038, duration: exitDuration, ease } }}>
          <button ref={active ? currentButton : undefined} type="button" className="stage-timeline-step" aria-current={active ? 'step' : undefined} aria-label={`Stage ${number}: ${stage.name}${active ? ', current stage' : ''}`} disabled={isNewProject && !active} onPointerDown={event => { if (event.currentTarget.disabled) onClose() }} onClick={event => { event.stopPropagation(); onSelect(stage.view) }}>
            <span className="stage-timeline-marker" aria-hidden="true" />
            <span className="stage-timeline-art"><StageIcon view={stage.view} size={active ? 96 : 72} glossy /></span>
            <span className="stage-timeline-copy"><span className="stage-timeline-label">{stage.name}</span><span className="stage-timeline-description">{active ? stage.description : 'Continue here'}</span></span>
            <ArrowUpRight className="stage-timeline-action" size={17} aria-hidden="true" />
          </button>
        </motion.li>
      })}</ol></nav>
    </section>
  </motion.dialog>, document.body)
}

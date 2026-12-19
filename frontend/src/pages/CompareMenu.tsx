import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import type { Candidate } from './candidateData'
import './compare-menu.css'

type Props = {
  candidate: Candidate
  candidates: Candidate[]
  metric: string
  onCompare: (otherId: string) => void
}

/** A viewport-level menu so the scrollable molecular viewer never clips the choices. */
export function CompareMenu({ candidate, candidates, metric, onCompare }: Props) {
  const uid = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const firstFocus = useRef<'first' | 'last'>('first')
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ left: 0, top: 0, width: 300, maxHeight: 320 })
  const choices = candidates.filter(item => item.id !== candidate.id)

  function close(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    if (!open || !trigger.current) return
    const positionMenu = () => {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const gutter = 12
      const width = Math.min(304, window.innerWidth - gutter * 2)
      const idealHeight = Math.min(360, 44 + choices.length * 48)
      const below = window.innerHeight - rect.bottom - gutter - 8
      const above = rect.top - gutter - 8
      const placeAbove = below < Math.min(idealHeight, 180) && above > below
      const maxHeight = Math.max(80, Math.min(idealHeight, placeAbove ? above : below))
      const top = placeAbove ? Math.max(gutter, rect.top - maxHeight - 8) : Math.min(rect.bottom + 8, window.innerHeight - maxHeight - gutter)
      setPosition({
        left: Math.max(gutter, Math.min(rect.right - width, window.innerWidth - width - gutter)),
        top, width, maxHeight,
      })
    }
    positionMenu()
    const buttons = menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    const focused = firstFocus.current === 'last' ? buttons?.[buttons.length - 1] : buttons?.[0]
    focused?.focus({ preventScroll: true })
    window.addEventListener('resize', positionMenu)
    // Scrolling the menu itself should not move its anchor; scrolling a viewer does.
    const onScroll = (event: Event) => { if (!menu.current?.contains(event.target as Node)) positionMenu() }
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', positionMenu)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, choices.length])

  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    if (event.key === 'Tab') {
      // Return to the trigger before the browser advances through the page's
      // natural tab order, rather than traversing the portal at the body end.
      close(true)
      return
    }
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
    if (!buttons.length) return
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    let next: number
    if (event.key === 'ArrowDown') next = (index + 1) % buttons.length
    else if (event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = buttons.length - 1
    else return
    event.preventDefault()
    buttons[next].focus()
  }

  return <>
    <button ref={trigger} type="button" className="candidate-compare-trigger"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `${uid}-menu` : undefined}
      disabled={!choices.length} onClick={() => { firstFocus.current = 'first'; setOpen(value => !value) }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          firstFocus.current = event.key === 'ArrowUp' ? 'last' : 'first'
          setOpen(true)
        }
      }}>
      Compare against <ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && createPortal(<div ref={menu} className="candidate-compare-popover" style={position} onKeyDown={navigate}>
      <p className="candidate-compare-heading">Compare {candidate.id} with</p>
      <div id={`${uid}-menu`} className="candidate-compare-options" role="menu" aria-label={`Compare ${candidate.id} against`}>
        {choices.map(item => <button key={item.id} type="button" role="menuitem" tabIndex={-1}
          aria-label={`Compare with ${item.id}`} onClick={() => { close(true); onCompare(item.id) }}>
          <strong>{item.id}</strong>
          <span>{item.confidence === null ? 'No score' : <>{item.confidence}<small>{metric}</small></>}</span>
        </button>)}
      </div>
    </div>, document.body)}
  </>
}

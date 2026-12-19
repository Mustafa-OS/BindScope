import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useIsPresent } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'
import './SelectMenu.css'

export type SelectMenuOption = { value: string; label: string; description?: string; meta?: string; disabled?: boolean }
type Props = {
  label: string
  value: string
  options: SelectMenuOption[]
  onChange: (value: string) => void
  disabled?: boolean
  className?: string
}
type Position = { left: number; top: number; width: number; maxHeight: number; above: boolean }

/** A select-only combobox. Focus stays on its trigger while options live above scroll masks. */
export function SelectMenu({ label, value, options, onChange, disabled = false, className = '' }: Props) {
  const id = useId()
  const present = useIsPresent()
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const typeahead = useRef({ query: '', time: 0 })
  const [open, setOpen] = useState(false)
  const [activeValue, setActiveValue] = useState<string | null>(null)
  const [position, setPosition] = useState<Position | null>(null)
  const selected = options.find(option => option.value === value)
  const enabled = options.filter(option => !option.disabled)
  const unavailable = disabled || enabled.length === 0
  const expanded = open && present && !unavailable
  const activeIndex = options.findIndex(option => option.value === activeValue && !option.disabled)

  function close(restoreFocus = false) {
    setOpen(false)
    typeahead.current = { query: '', time: 0 }
    if (restoreFocus && present) trigger.current?.focus({ preventScroll: true })
  }

  function show(fallback: 'first' | 'last' = 'first') {
    if (unavailable) return
    const option = selected && !selected.disabled ? selected : fallback === 'last' ? enabled.at(-1) : enabled[0]
    setActiveValue(option?.value ?? null)
    setPosition(null)
    setOpen(true)
  }

  function choose(option?: SelectMenuOption) {
    if (!option || option.disabled || unavailable) return
    close(true)
    onChange(option.value)
  }

  useEffect(() => {
    if (!present || unavailable) setOpen(false)
  }, [present, unavailable])

  useLayoutEffect(() => {
    if (!expanded) return
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const viewport = window.visualViewport
      const viewportLeft = viewport?.offsetLeft ?? 0
      const viewportTop = viewport?.offsetTop ?? 0
      const viewportWidth = viewport?.width ?? window.innerWidth
      const viewportHeight = viewport?.height ?? window.innerHeight
      const gutter = 12
      const gap = 7
      const width = Math.min(Math.max(rect.width, 240), viewportWidth - gutter * 2)
      const naturalHeight = Math.min(376, (list.current?.scrollHeight ?? options.length * 52) + 12)
      const below = Math.max(0, viewportTop + viewportHeight - rect.bottom - gutter - gap)
      const above = Math.max(0, rect.top - viewportTop - gutter - gap)
      const placeAbove = below < Math.min(naturalHeight, 200) && above > below
      const maxHeight = Math.min(naturalHeight, Math.max(0, placeAbove ? above : below))
      const top = placeAbove ? rect.top - gap - maxHeight : rect.bottom + gap
      setPosition({
        left: Math.max(viewportLeft + gutter, Math.min(rect.left, viewportLeft + viewportWidth - width - gutter)),
        top: Math.max(viewportTop + gutter, Math.min(top, viewportTop + viewportHeight - maxHeight - gutter)),
        width, maxHeight, above: placeAbove,
      })
    }
    place()
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || !popup.current?.contains(event.target)) place() }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', scroll, true)
    window.visualViewport?.addEventListener('resize', place)
    window.visualViewport?.addEventListener('scroll', place)
    const resizeObserver = new ResizeObserver(place)
    if (trigger.current) resizeObserver.observe(trigger.current)
    const intersectionObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => !entry.isIntersecting)) setOpen(false)
    })
    if (trigger.current) intersectionObserver.observe(trigger.current)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', scroll, true)
      window.visualViewport?.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('scroll', place)
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
    }
  }, [expanded, options])

  useEffect(() => {
    if (!expanded) return
    const outside = (event: Event) => {
      const target = event.target
      if (target instanceof Node && !trigger.current?.contains(target) && !popup.current?.contains(target)) close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [expanded])

  useLayoutEffect(() => {
    if (!expanded || activeIndex < 0) return
    const option = document.getElementById(`${id}-option-${activeIndex}`)
    const parent = list.current
    if (!option || !parent) return
    const optionRect = option.getBoundingClientRect()
    const listRect = parent.getBoundingClientRect()
    if (optionRect.top < listRect.top) parent.scrollTop -= listRect.top - optionRect.top
    else if (optionRect.bottom > listRect.bottom) parent.scrollTop += optionRect.bottom - listRect.bottom
  }, [expanded, activeIndex, id, position?.maxHeight])

  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (unavailable) return
    if (event.key === 'Escape' && expanded) {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    if (event.key === 'Tab') {
      // Options never join the tab order. Returning focus only matters for a
      // touch interaction that focused a portal option before Tab was pressed.
      if (expanded) close(true)
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!expanded) show(event.key === 'ArrowUp' ? 'last' : 'first')
      else {
        const index = enabled.findIndex(option => option.value === activeValue)
        const next = index < 0 ? event.key === 'ArrowUp' ? enabled.length - 1 : 0 : (index + (event.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length
        setActiveValue(enabled[next].value)
      }
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      if (!expanded) { setPosition(null); setOpen(true) }
      setActiveValue((event.key === 'Home' ? enabled[0] : enabled.at(-1))!.value)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (expanded) choose(options[activeIndex])
      else show()
      return
    }
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    const now = performance.now()
    const letter = event.key.toLocaleLowerCase()
    const previous = now - typeahead.current.time < 700 ? typeahead.current.query : ''
    const query = previous + letter
    typeahead.current = { query, time: now }
    const repeated = [...query].every(character => character === letter)
    const search = repeated ? letter : query
    const current = enabled.findIndex(option => option.value === (expanded ? activeValue : value))
    const start = repeated ? current + 1 : Math.max(0, current)
    const ordered = Array.from({ length: enabled.length }, (_, index) => enabled[(start + index + enabled.length) % enabled.length])
    const match = ordered.find(option => option.label.toLocaleLowerCase().startsWith(search))
    if (!expanded) { setPosition(null); setOpen(true) }
    setActiveValue(match?.value ?? activeValue ?? selected?.value ?? enabled[0].value)
  }

  return <div className={`select-menu-field ${className}`}>
    <span className="select-menu-label" id={`${id}-label`}>{label}</span>
    <button ref={trigger} type="button" role="combobox" className="select-menu-trigger"
      aria-labelledby={`${id}-label`} aria-controls={expanded ? `${id}-listbox` : undefined}
      aria-expanded={expanded} aria-haspopup="listbox" aria-activedescendant={expanded && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
      disabled={unavailable} onClick={() => expanded ? close() : show()} onKeyDown={navigate}>
      <span className="select-menu-value">{(selected?.label ?? value) || 'Choose an option'}</span>
      {selected?.meta && <span className="select-menu-value-meta">{selected.meta}</span>}
      <ChevronDown size={16} strokeWidth={1.7} aria-hidden="true" />
    </button>
    {expanded && createPortal(<div ref={popup} className="select-menu-popover" data-side={position?.above ? 'above' : 'below'}
      style={position ? { left: position.left, top: position.top, width: position.width, maxHeight: position.maxHeight } : { left: 0, top: 0, width: Math.min(Math.max(trigger.current?.getBoundingClientRect().width ?? 240, 240), window.innerWidth - 24), visibility: 'hidden' }}
      onKeyDown={navigate}>
      <div ref={list} role="listbox" id={`${id}-listbox`} aria-labelledby={`${id}-label`} className="select-menu-options">
        {options.map((option, index) => <button key={option.value} type="button" role="option" id={`${id}-option-${index}`}
          className="select-menu-option" tabIndex={-1} disabled={option.disabled} aria-disabled={option.disabled || undefined}
          aria-selected={option.value === value} data-active={index === activeIndex || undefined}
          onMouseDown={event => event.preventDefault()} onPointerMove={event => { if (event.pointerType === 'mouse' && !option.disabled) setActiveValue(option.value) }}
          onClick={() => choose(option)}>
          <span className="select-menu-option-copy"><strong>{option.label}</strong>{option.description && <small>{option.description}</small>}</span>
          {option.meta && <span className="select-menu-option-meta">{option.meta}</span>}
          <span className="select-menu-option-check" aria-hidden="true">{option.value === value && <Check size={15} strokeWidth={1.8} />}</span>
        </button>)}
      </div>
    </div>, document.body)}
  </div>
}

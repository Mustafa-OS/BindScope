import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { Asset, DesignIcon } from './Asset'
import type { Project } from '../model'
import './ProjectSearch.css'

type Props = {
  projects: Project[]
  value: string
  onChange: (value: string) => void
  onSelect: (id: string) => void
  showResults: boolean
}

export function ProjectSearch({ projects, value, onChange, onSelect, showResults }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const nearRef = useRef(false)
  const focusRequested = useRef(false)
  const [near, setNear] = useState(false)
  const [focused, setFocused] = useState(false)
  const [opened, setOpened] = useState(false)
  const id = useId()
  const query = value.trim().toLowerCase()
  const expanded = near || focused || opened || Boolean(value)
  const matches = projects.filter(project => `${project.name} ${project.description}`.toLowerCase().includes(query))

  const approach = useCallback((next: boolean) => {
    nearRef.current = next
    setNear(next)
  }, [])
  const openAndFocus = useCallback(() => {
    focusRequested.current = true
    setOpened(true)
    input.current?.focus({ preventScroll: true })
    if (document.activeElement === input.current) focusRequested.current = false
  }, [])

  useEffect(() => {
    if (expanded && focusRequested.current) {
      input.current?.focus({ preventScroll: true })
      focusRequested.current = false
    }
  }, [expanded, opened])

  useEffect(() => {
    let frame = 0
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const bounds = container.current?.getBoundingClientRect()
        if (!bounds) return
        const padding = nearRef.current ? 42 : 26
        const close = event.clientX >= bounds.left - padding && event.clientX <= bounds.right + padding
          && event.clientY >= bounds.top - padding && event.clientY <= bounds.bottom + padding
        if (close) {
          clearTimeout(closeTimer)
          closeTimer = undefined
          if (!nearRef.current) approach(true)
        } else if (nearRef.current && closeTimer === undefined) {
          closeTimer = setTimeout(() => { approach(false); closeTimer = undefined }, 180)
        }
      })
    }
    const leave = () => { clearTimeout(closeTimer); closeTimer = undefined; approach(false) }
    window.addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', leave)
    window.addEventListener('blur', leave)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(closeTimer)
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', leave)
      window.removeEventListener('blur', leave)
    }
  }, [approach])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        openAndFocus()
      }
      if (event.key === 'Escape' && expanded) {
        event.preventDefault()
        focusRequested.current = false
        onChange('')
        setOpened(false)
        setFocused(false)
        approach(false)
        trigger.current?.focus({ preventScroll: true })
      }
    }
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpened(false)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', outside)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', outside) }
  }, [expanded, onChange, openAndFocus, approach])

  function select(project: Project) {
    focusRequested.current = false
    setOpened(false)
    setFocused(false)
    approach(false)
    onChange('')
    onSelect(project.id)
  }

  return <div ref={container} className={`project-search ${expanded ? 'is-expanded' : ''}`}
    onFocusCapture={event => { if (!trigger.current?.contains(event.target)) setFocused(true) }}
    onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setFocused(false)
        setOpened(false)
      }
    }}>
    <button ref={trigger} className="search-trigger" type="button" aria-label="Open project search" aria-expanded={expanded} aria-controls={`${id}-field`} title="Search projects (⌘ / Ctrl K)" onClick={openAndFocus}>
      <Search className="search-icon" size={20} strokeWidth={1.8} aria-hidden="true" /><span className="rail-label">Search projects</span>
    </button>
    <form id={`${id}-field`} className="search-input-row" inert={!expanded} aria-hidden={!expanded || undefined} role="search" onSubmit={event => { event.preventDefault(); if (query && matches[0]) select(matches[0]) }}>
      <Search className="search-field-icon" size={20} strokeWidth={1.8} aria-hidden="true" onClick={() => input.current?.focus()} />
      <input ref={input} aria-label="Search projects" placeholder="Search projects…" value={value} autoComplete="off" spellCheck={false} onChange={event => onChange(event.target.value)} onKeyDown={event => {
        if (event.key === 'ArrowDown' && query && showResults) {
          event.preventDefault()
          container.current?.querySelector<HTMLButtonElement>('.search-results button')?.focus()
        }
      }} />
      {value ? <button className="clear-search" type="button" aria-label="Clear search" onClick={() => { onChange(''); input.current?.focus() }}><X size={15} /></button> : <kbd aria-hidden="true">⌘ K</kbd>}
    </form>
    {expanded && showResults && query && <div className="search-results" aria-label="Matching projects">
      {matches.map(project => <button key={project.id} type="button" onClick={() => select(project)}><Asset kind={project.asset} size={32} /><span>{project.name}</span><DesignIcon name="arrow" /></button>)}
      {!matches.length && <p role="status">No matching projects</p>}
    </div>}
  </div>
}

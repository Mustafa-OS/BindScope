import { useEffect, useRef, type RefObject } from 'react'
import { useReducedMotion } from 'motion/react'

/** Follow the growing timeline smoothly, unless the reader scrolls back up. */
export function useResearchScroll(content: RefObject<HTMLElement | null>, end: RefObject<HTMLDivElement | null>, paused: boolean) {
  const follow = useRef(true)
  const reducedMotion = useReducedMotion()
  useEffect(() => {
    const element = content.current
    const scroll = element?.closest<HTMLElement>('.page-scroll')
    if (!element || !scroll || paused) return
    let frame = 0
    let lastFrame = 0
    let lastTop = scroll.scrollTop
    const onScroll = () => {
      const nearEnd = (end.current?.getBoundingClientRect().bottom ?? 0) - scroll.getBoundingClientRect().bottom < 100
      if (nearEnd) follow.current = true
      else if (scroll.scrollTop < lastTop - 1) follow.current = false
      lastTop = scroll.scrollTop
    }
    const tick = (now: number) => {
      frame = 0
      if (!follow.current || !end.current) return
      const distance = end.current.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom + 20
      const remaining = Math.min(distance, scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop)
      if (remaining < .8) return
      const elapsed = lastFrame ? Math.min(now - lastFrame, 48) : 16
      lastFrame = now
      scroll.scrollTop += reducedMotion ? remaining : remaining * (1 - Math.exp(-elapsed / 90))
      frame = requestAnimationFrame(tick)
    }
    const schedule = () => {
      if (!frame && follow.current) { lastFrame = 0; frame = requestAnimationFrame(tick) }
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(element)
    scroll.addEventListener('scroll', onScroll, { passive: true })
    schedule()
    return () => { observer.disconnect(); scroll.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [content, end, paused, reducedMotion])
  return follow
}

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import type { ResearchActivity as Activity } from '../api'

export function ElapsedTime({ startedAt, finishedAt, running, prefix = 'Worked for' }: {
  startedAt?: string | null; finishedAt?: string | null; running: boolean; prefix?: string
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running) return
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [running])
  if (!startedAt) return null
  const started = Date.parse(startedAt)
  const ended = finishedAt ? Date.parse(finishedAt) : now
  if (!Number.isFinite(started) || !Number.isFinite(ended)) return null
  const seconds = Math.max(0, Math.floor((ended - started) / 1000))
  return <small className="research-elapsed">{prefix} {seconds >= 60 ? `${Math.floor(seconds / 60)}m ` : ''}{seconds % 60}s</small>
}

/** Animate measured height rather than scaling text or replacing the whole row. */
export function ResearchStep({ title, children, running = false, failed = false, animate = true }: {
  title: string; children: ReactNode; running?: boolean; failed?: boolean; animate?: boolean
}) {
  const body = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()
  const reducedMotion = useReducedMotion()
  useLayoutEffect(() => {
    const element = body.current
    if (!element) return
    const measure = () => setHeight(element.getBoundingClientRect().height)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return <motion.div className="research-step" data-status={failed ? 'failed' : running ? 'running' : 'completed'}
    initial={animate && !reducedMotion ? { opacity: 0, height: 0 } : false}
    animate={{ opacity: 1, height: height ?? 'auto' }}
    transition={{ height: { duration: reducedMotion ? 0 : .3, ease: [.22, 1, .36, 1] }, opacity: { duration: reducedMotion ? 0 : .24 } }}>
    <div className="research-step-track" aria-hidden="true">
      <motion.span className="research-step-line" initial={animate && !reducedMotion ? { scaleY: 0 } : false}
        animate={{ scaleY: 1 }} transition={{ duration: reducedMotion ? 0 : .42, ease: [.22, 1, .36, 1] }} />
      <span className="research-step-dot" />
    </div>
    <div ref={body} className="research-body"><h3>{title}</h3>{children}</div>
  </motion.div>
}

/** Stable word keys fade only newly received words. Hold an unfinished word
 * until its boundary arrives so it doesn't jump between lines mid-token. */
function StreamingText({ text, running, animate }: { text: string; running: boolean; animate: boolean }) {
  const words = text.match(/\S+\s*/gu) ?? []
  if (running && !/\s$/.test(text)) words.pop()
  return <>{words.map((word, index) => <span key={index} className={animate ? 'research-word' : undefined}>{word}</span>)}</>
}

function InlineText({ text, running, animate }: { text: string; running: boolean; animate: boolean }) {
  const parts = text.split(/(\*\*[\s\S]*?(?:\*\*|$)|\*[^*\n]+(?:\*|$)|`[^`\n]*(?:`|$))/g)
  return <>{parts.map((part, index) => {
    const props = { running: running && index === parts.length - 1, animate }
    if (part.startsWith('**')) return <strong key={index}><StreamingText {...props} text={part.slice(2).replace(/\*\*$/, '')} /></strong>
    if (part.startsWith('*')) return <em key={index}><StreamingText {...props} text={part.slice(1).replace(/\*$/, '')} /></em>
    if (part.startsWith('`')) return <code key={index}><StreamingText {...props} text={part.slice(1).replace(/`$/, '')} /></code>
    return <StreamingText key={index} {...props} text={part} />
  })}</>
}

/** Use the same markup while streaming and after completion, including older
 * replies that contain lists or comparison tables. */
function ResearchProse({ text, running, animate }: { text: string; running: boolean; animate: boolean }) {
  const blocks = text.split(/\n{2,}/)
  return <>{blocks.map((block, index) => {
    const lines = block.split('\n')
    const active = running && index === blocks.length - 1
    if (lines[0]?.trim().startsWith('|') && lines.length > 2) {
      const rows = lines.filter(line => line.trim().startsWith('|')).map(line => line.split('|').slice(1, -1).map(cell => cell.trim()))
      const [head, , ...body] = rows
      return <div className="research-table" key={index}><table className="prose-table">
        <thead><tr>{head.map((cell, column) => <th key={column}><InlineText text={cell} running={false} animate={animate} /></th>)}</tr></thead>
        <tbody>{body.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, column) => <td key={column}><InlineText text={cell} running={false} animate={animate} /></td>)}</tr>)}</tbody>
      </table></div>
    }
    if (lines.every(line => /^\s*[-*]\s/.test(line) || !line.trim())) return <ul key={index}>
      {lines.filter(line => line.trim()).map((line, lineIndex) => <li key={lineIndex}><InlineText
        text={line.replace(/^\s*[-*]\s/, '')} running={active && lineIndex === lines.length - 1} animate={animate} /></li>)}
    </ul>
    return <p key={index}>{lines.map((line, lineIndex) => <Fragment key={lineIndex}>
      <InlineText text={line.replace(/^#{1,6}\s+/, '')} running={active && lineIndex === lines.length - 1} animate={animate} />
      {lineIndex < lines.length - 1 && <br />}
    </Fragment>)}</p>
  })}</>
}

export function ResearchText({ text, running = false, animate = true }: { text: string; running?: boolean; animate?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const paragraph = useRef<HTMLDivElement>(null)
  // A running row stays expanded through completion; finishing a stream must
  // never collapse the text the user is currently reading.
  const wasLive = useRef(running)
  const compact = !wasLive.current && !running && !expanded
  useLayoutEffect(() => {
    const element = paragraph.current
    if (!element) return
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight)
      setOverflows(element.scrollHeight > lineHeight * 3 + 2)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [text])
  return <>
    <div ref={paragraph} className={`research-copy ${compact ? 'is-compact' : ''}`}>
      <ResearchProse text={text} running={running} animate={animate} />
    </div>
    {!wasLive.current && overflows && <button type="button" className="research-expand" aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>{expanded ? 'Show less' : 'Read full update'}</button>}
  </>
}

export function ResearchActivity({ item, animate = true }: { item: Activity; animate?: boolean }) {
  const running = item.status === 'running'
  return <ResearchStep title={item.kind === 'reasoning' ? 'Research notes' : item.title}
    running={running} failed={item.status === 'failed'} animate={animate}>
    {item.text && <ResearchText text={item.text} running={running} animate={animate} />}
    {item.status === 'failed' && <small className="research-error">This step did not finish successfully.</small>}
    {item.kind === 'tool' && <ElapsedTime startedAt={item.started_at} finishedAt={item.finished_at} running={running} />}
  </ResearchStep>
}

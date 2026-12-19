import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useIsPresent, useReducedMotion } from 'motion/react'
import { X } from 'lucide-react'
import { DesignIcon } from './Asset'
import type { LabAssistantContext } from './assistantContext'

export function PromptOverlay({ onClose, context }: { onClose: () => void; context: LabAssistantContext | null }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [answer, setAnswer] = useState('')
  const [reply, setReply] = useState('')
  const present = useIsPresent()
  const reducedMotion = useReducedMotion()
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const element = dialog.current
    element?.showModal()
    input.current?.focus()
    return () => { element?.close(); opener?.focus() }
  }, [])
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!answer.trim()) return
    setReply('In this demo, record the instrument reading and its unit for the current sample. Keep target, interferent and blank measurements separate, and attach the original data file. Use your approved reference protocol for the actual experimental procedure.')
  }
  return createPortal(<motion.dialog ref={dialog} className={`prompt-dialog ${present ? '' : 'prompt-closing'}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reducedMotion ? .1 : .22 }} inert={!present} aria-hidden={!present || undefined} onCancel={e => { e.preventDefault(); onClose() }} aria-labelledby="prompt-title">
    <button className="icon-button prompt-close" onClick={onClose} aria-label="Close prompt"><X size={24} /></button>
    <motion.form className="prompt-content lab-assistant-content" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: reducedMotion ? .1 : .26 }} onSubmit={submit}>
      <span className="eyebrow">Demo · example guidance</span>
      <h2 id="prompt-title">Lab assistant</h2>
      {context && <section className="assistant-guidance" aria-label="Current step guidance">
        <h3>{context.heading}</h3>
        <p><strong>Why this step.</strong> {context.why}</p>
        {context.watch && <p><strong>Watch for.</strong> {context.watch}</p>}
      </section>}
      <input ref={input} className="plain-input" value={answer} onChange={e => setAnswer(e.target.value)} placeholder="Ask a question…" aria-label="Question for lab assistant" autoComplete="off" />
      {reply && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="assistant-reply" role="status"><span className="eyebrow">Demo assistant · example response</span><p>{reply}</p></motion.div>}
      <div className="prompt-actions"><button className="text-action" disabled={!answer.trim()}>Ask<DesignIcon name="arrow" /></button></div>
    </motion.form>
  </motion.dialog>, document.body)
}

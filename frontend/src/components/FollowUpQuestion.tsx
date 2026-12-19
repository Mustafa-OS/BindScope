import { useEffect, useRef, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { motion, useIsPresent, useReducedMotion } from 'motion/react'
import { X } from 'lucide-react'
import type { FollowUpQuestion as Question } from '../api'
import { DesignIcon } from './Asset'
import { StageIcon } from './StageIcon'

/** The question and choices come from the agent; free text always remains available. */
export function FollowUpQuestion({ question, answer, busy, error, onChange, onSubmit, onClose }: {
  question: Question
  answer: string
  busy: boolean
  error: string | null
  onChange: (value: string) => void
  onSubmit: () => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const present = useIsPresent()
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const element = dialog.current
    if (!element?.open) element?.showModal()
    input.current?.focus()
    return () => { element?.close(); if (opener?.isConnected) opener.focus() }
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (answer.trim() && !busy) onSubmit()
  }

  return createPortal(<motion.dialog ref={dialog}
    className={`prompt-dialog follow-up-dialog ${present ? '' : 'prompt-closing'}`}
    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
    transition={{ duration: reducedMotion ? 0 : .22 }} inert={!present}
    aria-hidden={!present || undefined} aria-labelledby="follow-up-title"
    aria-describedby={question.context ? 'follow-up-context' : undefined}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <button type="button" className="icon-button prompt-close" onClick={onClose} aria-label="Back to research"><X size={24} /></button>
    <motion.form className="follow-up-content" onSubmit={submit}
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : .26 }}>
      <div className="follow-up-title-row"><StageIcon view="identify" size={72} glossy /><h2 id="follow-up-title">{question.question}</h2></div>
      <div className="follow-up-body">
      {question.context && <p id="follow-up-context" className="follow-up-context">{question.context}</p>}
      <textarea ref={input} className="plain-input follow-up-input" rows={2}
        aria-label="Your answer" placeholder="Type your answer…" value={answer}
        disabled={busy} onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (answer.trim() && !busy) onSubmit()
          }
        }} />
      {!!question.options?.length && <div className="quick-answers follow-up-options" role="group" aria-label="Suggested answers">
        {question.options.map(option => <button type="button" key={option}
          className={answer === option ? 'selected' : ''} aria-pressed={answer === option}
          disabled={busy} onClick={() => { onChange(option); input.current?.focus() }}>{option}</button>)}
      </div>}
      {error && <p className="research-error" role="alert">Your answer could not be sent. {error}</p>}
      <div className="prompt-actions"><button className="text-action" disabled={busy || !answer.trim()}>
        {busy ? 'Continuing…' : 'Continue research'}<DesignIcon name="arrow" />
      </button></div>
      </div>
    </motion.form>
  </motion.dialog>, document.body)
}

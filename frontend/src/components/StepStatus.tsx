import type { ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { statusLabel, type StepStatus } from '../demo/workflow'
import './step-status.css'

/** One marker for every step in the app. The state is read from data-status, never guessed from colour. */
export function StatusDot({ status, children, size = 22 }: { status: StepStatus; children?: ReactNode; size?: number }) {
  return <span className="status-dot" data-status={status} style={{ width: size, height: size }} role="img" aria-label={statusLabel[status]}>
    {status === 'completed' ? <Check size={size * .58} strokeWidth={2.8} aria-hidden="true" /> : status === 'failed' ? <X size={size * .58} strokeWidth={2.8} aria-hidden="true" /> : status === 'running' ? null : children}
  </span>
}

/** A failed step always says what happened and offers the one way forward. */
export function StepFailure({ error, onRetry, label = 'Retry step' }: { error?: string; onRetry: () => void; label?: string }) {
  return <div className="step-failure" role="alert"><p>{error || 'This step did not finish.'}</p><button type="button" className="button-secondary" onClick={onRetry}>{label}</button></div>
}

/** Placeholder lines for content a running step has not produced yet. */
export function Pending({ lines = 2, label }: { lines?: number; label: string }) {
  return <span className="pending" role="status" aria-label={label}>{Array.from({ length: lines }, (_, index) => <i key={index} style={{ width: `${88 - index * 26}%` }} />)}</span>
}

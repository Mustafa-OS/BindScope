import { Sparkles } from 'lucide-react'
import './AssistantNotch.css'

export function AssistantNotch({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  return <button className="assistant-notch" type="button" aria-label="Lab assistant" aria-haspopup="dialog" aria-expanded={open} onClick={onOpen}>
    <Sparkles size={16} strokeWidth={1.7} aria-hidden="true" /><span>Lab assistant</span>
  </button>
}

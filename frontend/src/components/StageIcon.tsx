import type { View } from '../model'
import { stageIdentityForView } from '../stageIdentity'
import { Asset } from './Asset'

/** Use the same artwork and colour wherever a workflow stage is represented. */
export function StageIcon({ view, size = 34, className = '', glossy = false }: { view: View; size?: number; className?: string; glossy?: boolean }) {
  const stage = stageIdentityForView(view)
  return stage ? <Asset kind={stage.asset} tone={stage.tint} size={size} className={className} glossy={glossy} /> : null
}

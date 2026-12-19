import type { AssetKind, ProjectIconKind } from './components/Asset'
import { stages, type View } from './model'

export interface StageIdentity {
  view: View
  name: string
  description: string
  asset: Exclude<AssetKind, ProjectIconKind | 'ribbon' | 'loop'>
  color: string
  tint: string
}

/** Clear research glass gradually deepens into blue as the workflow progresses. */
export const stageIdentities: StageIdentity[] = [
  { view: 'define', name: 'Define', description: 'Start with your sensing question.', asset: 'cube', color: '#747e89', tint: '#b8bdc3' },
  { view: 'identify', name: 'Identify', description: 'Explore targets and their context.', asset: 'gyro', color: '#6d808f', tint: '#b8c2ca' },
  { view: 'candidates', name: 'Design', description: 'Find and compare your candidates.', asset: 'surface', color: '#60809d', tint: '#91abc0' },
  { view: 'setup', name: 'Prepare', description: 'Bring your experiment together.', asset: 'lab', color: '#4f7296', tint: '#6f94b6' },
  { view: 'runner', name: 'Experiment', description: 'Run your plan and capture data.', asset: 'droplet', color: '#3e6590', tint: '#4f78a3' },
  { view: 'results', name: 'Results', description: 'See what the evidence tells you.', asset: 'evidence', color: '#2f527e', tint: '#345b8c' },
  { view: 'history', name: 'Iterate', description: 'Reflect, refine, and explore again.', asset: 'torus', color: '#223e66', tint: '#203e68' },
]

export const stageAssetKinds = stageIdentities.map(stage => stage.asset)

/** Subviews retain the same identity as their parent stage. */
export function stageIdentityForView(view: View): StageIdentity | undefined {
  return stageIdentities[stages[view][1] - 1]
}

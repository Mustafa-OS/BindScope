import { useId, type CSSProperties } from 'react'
import './Asset.css'

export type AssetKind = 'cube' | 'surface' | 'droplet' | 'torus' | 'ribbon' | 'loop' | 'lab' | 'evidence' | 'helix' | 'pocket' | 'teardrop' | 'gem' | 'gyro' | 'trio'
export type ProjectIconKind = 'helix' | 'pocket' | 'teardrop' | 'gem' | 'trio'
const animations: Record<Exclude<AssetKind, 'ribbon'>, string> = {
  cube: '01-discovery-seed',
  surface: '02-molecular-knot',
  droplet: '03-simulation-orbit',
  torus: '06-iteration-loop',
  loop: '03-simulation-orbit',
  lab: '04-lab-prism',
  evidence: '05-evidence-lens',
  helix: '07-helix-twist',
  pocket: '08-binding-pocket',
  teardrop: '09-sample-droplet',
  gem: '10-crystal-gem',
  gyro: '11-gyro-rings',
  trio: '12-molecule-trio',
}
/** Icons a project can wear, with the name read out by assistive technology. */
export const projectIcons: { kind: ProjectIconKind; name: string }[] = [
  { kind: 'helix', name: 'Helix' }, { kind: 'pocket', name: 'Binding pocket' }, { kind: 'teardrop', name: 'Droplet' }, { kind: 'gem', name: 'Crystal' }, { kind: 'trio', name: 'Molecule' },
]

/** Keep older projects intact when their previous artwork becomes stage-only. */
export function projectIconKind(kind: AssetKind): ProjectIconKind {
  const replacements: Partial<Record<AssetKind, ProjectIconKind>> = {
    cube: 'gem', surface: 'trio', droplet: 'teardrop', torus: 'helix',
    loop: 'teardrop', lab: 'gem', evidence: 'pocket', gyro: 'helix', ribbon: 'helix',
  }
  return projectIcons.find(icon => icon.kind === kind)?.kind ?? replacements[kind] ?? 'helix'
}

/** Map the glass body to a fixed tint while retaining dark edges and white reflections. */
function glassChannel(channel: number, glossy: boolean) {
  // Keep the body tint, deepen the rim, and let existing specular reflections
  // reach white earlier. This adds shine without lifting the whole sculpture.
  if (glossy) return [0, channel * .08, channel * .2, channel * .4, channel * .66, channel * .86, channel, channel + (1 - channel) * .12, channel + (1 - channel) * .52, channel + (1 - channel) * .96, 1].join(' ')
  return [0, channel * .3, channel * .65, channel, channel + (1 - channel) * .38, 1].join(' ')
}

/** Original animated glass icons; molecular artwork is a separate illustration. */
export function Asset({ kind, size = 64, className = '', tone, glossy = false }: { kind: AssetKind; size?: number; className?: string; tone?: string; glossy?: boolean }) {
  const filterId = `glass-${useId()}`
  if (kind !== 'ribbon') {
    const file = animations[kind]
    const channels = tone ? [1, 3, 5].map(offset => parseInt(tone.slice(offset, offset + 2), 16) / 255) : undefined
    return <span aria-hidden="true" className={`design-asset design-asset-animated ${tone === undefined ? '' : 'design-asset-toned'} ${tone && glossy ? 'design-asset-glossy' : ''} ${className}`} style={{ width: size, height: size } as CSSProperties}>
      {channels && <svg className="asset-colour-filter" width="0" height="0" focusable="false">
        <defs><filter id={filterId} colorInterpolationFilters="sRGB">
          <feColorMatrix type="saturate" values="0" />
          <feComponentTransfer>
            <feFuncR type="table" tableValues={glassChannel(channels[0], glossy)} />
            <feFuncG type="table" tableValues={glassChannel(channels[1], glossy)} />
            <feFuncB type="table" tableValues={glassChannel(channels[2], glossy)} />
          </feComponentTransfer>
        </filter></defs>
      </svg>}
      <picture style={tone ? { filter: `url("#${filterId}")` } : undefined}>
        <source media="(prefers-reduced-motion: reduce)" srcSet={`./icons/still/${file}.png`} />
        <img src={`./icons/animated/${file}.webp`} width={size} height={size} alt="" draggable={false} decoding="async" />
      </picture>
    </span>
  }
  return <span aria-hidden="true" className={`design-asset ${className}`} style={{ width: size, height: size } as CSSProperties}>
    <img src="./design/35f66.png" alt="" draggable={false} style={{ width: size * 3, height: size * 2, left: -size, top: -size }} />
  </span>
}

export function DesignIcon({ name, className = '' }: { name: 'home' | 'search' | 'arrow' | 'plus' | 'back'; className?: string }) {
  const paths = { home: 'f6344', search: '42624', arrow: '17de5', plus: '2c50d', back: '1dcc3' }
  return <img aria-hidden="true" alt="" className={`design-icon ${className}`} src={`./design/${paths[name]}.svg`} />
}

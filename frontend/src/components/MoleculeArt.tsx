import type { CSSProperties } from 'react'

/** A backbone trace drawn from the design's own amino acid sequence.
 *
 * Every candidate used to render the same stock illustration, so twenty
 * different binders looked identical. This draws each one from its sequence
 * instead, which means two designs look alike only when they are alike.
 *
 * It is a sketch, not a prediction. The turn angle at each residue comes from
 * that residue's secondary-structure propensity - helix formers curl, sheet
 * formers run straight, glycine and proline break the chain - so the drawing
 * reflects real sequence composition. It is NOT a folded structure, and the
 * caption in the interface says so. The real structural evidence is the iPTM
 * number and the selectivity margin beside it.
 */

// Chou-Fasman style grouping, coarse but real: these are the residues that
// favour each secondary structure.
const HELIX = 'AELMQKRH'
const SHEET = 'VIYCWFT'
const BREAK = 'GPND'
// Kyte-Doolittle hydropathy, used only to colour the trace.
const HYDRO: Record<string, number> = {
  A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4,
  H: -3.2, I: 4.5, L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8,
  T: -0.7, W: -0.9, Y: -1.3, V: 4.2,
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function trace(sequence: string) {
  // Walk the chain, turning by each residue's propensity. The result is a
  // deterministic 2D path: the same sequence always draws the same shape.
  const seed = hash(sequence)
  let angle = (seed % 360) * (Math.PI / 180)
  let x = 0
  let y = 0
  const points: [number, number][] = [[0, 0]]
  let hydro = 0

  for (let i = 0; i < sequence.length; i += 1) {
    const residue = sequence[i].toUpperCase()
    hydro += HYDRO[residue] ?? 0
    let turn: number
    if (BREAK.includes(residue)) turn = 2.05          // a sharp corner
    else if (HELIX.includes(residue)) turn = 0.92     // curls into a tight coil
    else if (SHEET.includes(residue)) turn = 0.10     // runs almost straight
    else turn = 0.44
    // Reverse direction every few residues so the chain folds back on itself
    // into something compact, the way a real domain packs, instead of
    // spiralling off the canvas.
    const flip = Math.floor(i / 7) % 2 === 0 ? 1 : -1
    angle += flip * (i % 3 === 0 ? -turn * 0.85 : turn)
    x += Math.cos(angle)
    y += Math.sin(angle)
    points.push([x, y])
  }
  return { points, hydro: hydro / Math.max(1, sequence.length), seed }
}

function pathFrom(points: [number, number][], size: number): string {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const spanX = Math.max(...xs) - minX || 1
  const spanY = Math.max(...ys) - minY || 1
  const span = Math.max(spanX, spanY)
  const pad = size * 0.1
  const scale = (size - pad * 2) / span
  // Centre whichever axis is the shorter one.
  const offX = pad + (size - pad * 2 - spanX * scale) / 2
  const offY = pad + (size - pad * 2 - spanY * scale) / 2
  const at = (p: [number, number]): [number, number] =>
    [offX + (p[0] - minX) * scale, offY + (p[1] - minY) * scale]

  // Catmull-Rom through the points, as a smooth cubic path.
  const pts = points.map(at)
  if (pts.length < 2) return ''
  let d = `M ${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i === 0 ? 0 : i - 1]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] ?? p2
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)},`
      + ` ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`
  }
  return d
}

export function MoleculeArt({ sequence, size = 160, className = '' }: {
  sequence: string | null | undefined
  size?: number
  className?: string
}) {
  if (!sequence) {
    return <span aria-hidden="true" className={`design-asset ${className}`}
      style={{ width: size, height: size, display: 'inline-block' } as CSSProperties} />
  }
  const { points, hydro, seed } = trace(sequence)
  const d = pathFrom(points, size)
  const id = `mol-${seed.toString(36)}-${size}`
  // Hydrophobic designs run warm, polar ones run cool, within the app's palette.
  const hue = 196 - Math.max(-30, Math.min(30, hydro * 26))
  const stroke = Math.max(2.5, size * 0.052)

  return (
    <span aria-hidden="true" className={`design-asset ${className}`}
      style={{ width: size, height: size, display: 'inline-block' } as CSSProperties}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}
        xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={`hsl(${hue} 72% 62%)`} />
            <stop offset="55%" stopColor={`hsl(${hue + 26} 64% 54%)`} />
            <stop offset="100%" stopColor={`hsl(${hue + 52} 58% 48%)`} />
          </linearGradient>
          <filter id={`${id}-glow`} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation={size * 0.022} result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        {/* A soft wide pass behind the trace reads as depth at small sizes. */}
        <path d={d} fill="none" stroke={`hsl(${hue} 70% 62% / 0.20)`}
          strokeWidth={stroke * 2.6} strokeLinecap="round" strokeLinejoin="round" />
        <path d={d} fill="none" stroke={`url(#${id}-g)`} strokeWidth={stroke}
          strokeLinecap="round" strokeLinejoin="round" filter={`url(#${id}-glow)`} />
      </svg>
    </span>
  )
}

/** The sequence to draw and display for a candidate.
 *
 * A real design brings its own. The seeded demo projects do not, and they used
 * to share one sample sequence truncated to each candidate's length - which
 * quietly implied that all twenty designs were the same molecule. An
 * illustrative sequence that at least differs per candidate is both better
 * looking and less misleading; the interface labels it as illustrative.
 */
export function sequenceFor(id: string, length: number, real?: string): string {
  if (real) return real
  const alphabet = 'ACDEFGHIKLMNPQRSTVWY'
  let h = hash(id)
  let out = ''
  // A nanobody framework shape: conserved-ish ends, variable middle, so the
  // drawings look like binders rather than noise.
  const framework = 'QVQLVESGGGLVQPGGSLRLSCAAS'
  const tail = 'WGQGTLVTVSS'
  out += framework.slice(0, Math.min(framework.length, Math.max(0, length - tail.length)))
  while (out.length < Math.max(0, length - tail.length)) {
    h = (h * 1103515245 + 12345) >>> 0
    out += alphabet[h % alphabet.length]
  }
  return (out + tail).slice(0, length)
}

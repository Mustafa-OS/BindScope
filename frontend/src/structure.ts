export type StructureFormat = 'pdb' | 'mmcif'

// Reopening an expanded view shares the downloaded coordinates. Keep only a
// small working set, and allow a failed request to be retried on reopening.
const cache = new Map<string, Promise<string>>()

export function loadStructureText(url: string): Promise<string> {
  const existing = cache.get(url)
  if (existing) return existing
  const pending = fetch(url)
    .then(response => {
      if (!response.ok) throw new Error('The structure file is unavailable. Reopen this candidate to retry.')
      return response.text()
    })
  cache.set(url, pending)
  if (cache.size > 16) cache.delete(cache.keys().next().value!)
  void pending.catch(() => { if (cache.get(url) === pending) cache.delete(url) })
  return pending
}

/** Kyte–Doolittle hydropathy, so a sequence can be drawn as the real thing it is. */
const hydropathy: Record<string, number> = {
  A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4, H: -3.2, I: 4.5,
  L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8, T: -0.7, W: -0.9, Y: -1.3, V: 4.2,
}
export const hydropathyOf = (residue: string) => hydropathy[residue.toUpperCase()] ?? 0

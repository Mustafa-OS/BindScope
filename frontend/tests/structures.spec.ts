import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

// Coordinate fixtures are local public PDB files. The mocked run deliberately
// uses different molecules/formats so a shared target preview cannot pass.
const pdb = await readFile(new URL('../../data/targets/1ALU.pdb', import.meta.url), 'utf8')
const complexPdb = await readFile(new URL('../../data/targets/1B09.pdb', import.meta.url), 'utf8')
const atomRows = complexPdb.split('\n').filter(line => line.startsWith('ATOM  '))
const cif = `data_mock_complex
#
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.pdbx_PDB_ins_code
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.auth_seq_id
_atom_site.auth_comp_id
_atom_site.auth_asym_id
_atom_site.auth_atom_id
_atom_site.pdbx_PDB_model_num
${atomRows.map((line, index) => {
  const atom = line.slice(12, 16).trim()
  const residue = line.slice(17, 20).trim()
  const chain = line.slice(21, 22).trim() || 'A'
  const position = line.slice(22, 26).trim()
  return ['ATOM', index + 1, line.slice(76, 78).trim() || atom[0], atom,
    line.slice(16, 17).trim() || '.', residue, chain, 1, position, '?',
    line.slice(30, 38).trim(), line.slice(38, 46).trim(), line.slice(46, 54).trim(),
    line.slice(54, 60).trim() || '1.0', line.slice(60, 66).trim() || '0.0',
    position, residue, chain, atom, 1].join(' ')
}).join('\n')}
#
`

function candidate(id: string, format: 'pdb' | 'mmcif', confidence: number) {
  return {
    design_id: id, sequence: 'QVQLVESGGGLVQAGGSLRLSCAAS', length: 24,
    modality: 'nanobody', target_iptm: confidence, interferents: [],
    selectivity_margin: 0.3, flags: [],
    structure: {
      url: `/structures/${id}.${format === 'mmcif' ? 'cif' : 'pdb'}`,
      format, source: 'tamarind', method: 'Boltz-2', kind: 'complex',
      label: `${id} predicted complex`,
    },
  }
}

const run = {
  run_id: 'viewer-run', request: 'Viewer test', state: 'done', stage: null,
  stages: { design: { status: 'done', detail: 'BoltzGen completed' } },
  use_fixtures: false,
  identified_target: { name: 'Test target', pdb_id: '1ALU' },
  candidates: [candidate('C-05', 'pdb', 0.82), candidate('C-07', 'mmcif', 0.91), candidate('C-12', 'pdb', 0.61)],
}

async function mockRun(page: Page) {
  const requests: string[] = []
  await page.addInitScript(() => {
    localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'viewer-run' } }))
  })
  await page.route('**://127.0.0.1:8000/**', async route => {
    const pathname = new URL(route.request().url()).pathname
    requests.push(pathname)
    if (pathname === '/result/viewer-run') return route.fulfill({ json: run })
    if (pathname === '/structures/C-05.pdb') return route.fulfill({ body: pdb, contentType: 'text/plain' })
    if (pathname === '/structures/C-07.cif') return route.fulfill({ body: cif, contentType: 'text/plain' })
    if (pathname === '/structures/C-12.pdb') return route.fulfill({ status: 404, body: 'Structure not found' })
    return route.abort()
  })
  return requests
}

test('loads each candidate’s returned PDB or mmCIF, with all complex chains and independent viewers', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const requests = await mockRun(page)
  await page.goto('/#candidates/protein')
  const viewer = page.locator('.candidate-viewer-column .structure-viewer')
  await expect(viewer).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await expect(viewer).toHaveAttribute('data-source', /\/structures\/C-07.cif$/)
  await expect(viewer).toHaveAttribute('data-format', 'mmcif')
  expect(Number(await viewer.getAttribute('data-atoms'))).toBeGreaterThan(1000)
  expect(Number(await viewer.getAttribute('data-chains'))).toBeGreaterThan(1)
  await expect(viewer.locator('canvas')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('single-structure.png'), fullPage: true })

  await page.getByRole('button', { name: 'Inspect C-05', exact: true }).click()
  await expect(viewer).toHaveAttribute('data-source', /\/structures\/C-05.pdb$/)
  await expect(viewer).toHaveAttribute('data-state', 'ready')
  await expect(viewer).toHaveAttribute('data-format', 'pdb')
  expect(Number(await viewer.getAttribute('data-atoms'))).toBeGreaterThan(1000)

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Structure file', exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('C-05.pdb')
  expect(await readFile((await download.path())!, 'utf8')).toBe(pdb)

  // Pointer and keyboard rotation must operate the actual rendered coordinates.
  const canvas = viewer.locator('canvas')
  const before = await canvas.screenshot()
  await viewer.focus()
  await page.keyboard.press('ArrowRight')
  const after = await canvas.screenshot()
  expect(before.equals(after), 'Rotating changes the molecular render').toBe(false)

  await page.getByRole('button', { name: 'Expand structure', exact: true }).click()
  const expanded = page.getByRole('dialog').locator('.structure-viewer')
  await expect(expanded).toHaveAttribute('data-state', 'ready')
  await expect(expanded).toHaveAttribute('data-source', /\/structures\/C-05.pdb$/)
  await expect(expanded.locator('canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Close expanded structure', exact: true }).click()
  await expect(page.locator('.candidate-viewer-dialog')).toHaveCount(0)

  const originalCanvas = await canvas.elementHandle()
  await page.getByRole('button', { name: 'Compare against', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Compare with C-07', exact: true }).click()
  await expect(page).toHaveURL(/#candidates\/protein$/)
  const left = page.locator('.candidate-viewer-column[data-candidate-id="C-05"]')
  const right = page.locator('.candidate-viewer-column[data-candidate-id="C-07"]')
  await expect(left.locator('.structure-viewer')).toHaveAttribute('data-state', 'ready')
  await expect(right.locator('.structure-viewer')).toHaveAttribute('data-state', 'ready')
  await expect(left.locator('.structure-viewer')).toHaveAttribute('data-source', /\/structures\/C-05.pdb$/)
  await expect(right.locator('.structure-viewer')).toHaveAttribute('data-source', /\/structures\/C-07.cif$/)
  await page.screenshot({ path: testInfo.outputPath('comparison-structures.png'), fullPage: true })
  expect(await originalCanvas!.evaluate(element => element === document.querySelector('[data-candidate-id="C-05"] canvas')), 'The original model stays mounted while comparison opens').toBe(true)
  expect(requests).toContain('/structures/C-05.pdb')
  expect(requests).toContain('/structures/C-07.cif')
  expect(requests.filter(path => path.startsWith('/structure/')), 'Candidate files take precedence over the target PDB').toEqual([])

  await page.setViewportSize({ width: 960, height: 720 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  for (const column of [left, right]) {
    const model = column.locator('.structure-viewer')
    await expect.poll(async () => {
      const [bounds, canvasBounds] = await Promise.all([model.boundingBox(), model.locator('canvas').boundingBox()])
      return Math.abs(bounds!.width - canvasBounds!.width)
    }).toBeLessThanOrEqual(2)
    await column.evaluate(element => { element.scrollTop = element.scrollHeight })
    await expect(column.locator('.candidate-insights .candidate-disclaimer')).toBeInViewport()
  }
  await right.locator('.stage-title').hover()
  await right.getByRole('button', { name: 'Remove C-07 from the comparison', exact: true }).click()
  await expect(page.locator('.candidate-viewer-column')).toHaveCount(1)
  expect(await originalCanvas!.evaluate(element => element === document.querySelector('[data-candidate-id="C-05"] canvas')), 'Removing the other candidate preserves the original molecular view').toBe(true)
  expect(errors).toEqual([])
})

test('a failed candidate file shows an error and does not silently display the target or a stale candidate', async ({ page }) => {
  const requests = await mockRun(page)
  await page.goto('/#candidates/protein')
  const viewer = page.locator('.candidate-viewer-column .structure-viewer')
  await expect(viewer).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Inspect C-12', exact: true }).click()
  await expect(viewer).toHaveAttribute('data-source', /\/structures\/C-12.pdb$/)
  await expect(viewer).toHaveAttribute('data-state', 'error')
  await expect(viewer).toContainText(/not available|unavailable|could not|unable|failed/i)
  await expect(viewer.locator('canvas')).not.toBeVisible()
  expect(requests.filter(path => path.startsWith('/structure/'))).toEqual([])

  await page.getByRole('button', { name: 'Inspect C-05', exact: true }).click()
  await expect(viewer).toHaveAttribute('data-state', 'ready')
  await expect(viewer).toHaveAttribute('data-source', /\/structures\/C-05.pdb$/)
  await expect(viewer.locator('canvas')).toBeVisible()
})


test('sequence uses compact controls and grouped residues, and copies the exact candidate sequence', async ({ page, context }, testInfo) => {
  await mockRun(page)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#candidates/protein')
  await page.getByRole('button', { name: 'Inspect C-05', exact: true }).click()
  const sequence = page.locator('[data-candidate-id="C-05"] .candidate-sequence')
  await expect(sequence.getByRole('button', { name: 'Show sequence', exact: true })).toHaveAttribute('aria-expanded', 'false')
  await expect(sequence.locator('.candidate-sequence-details')).toHaveCount(0)
  await expect(page.locator('.candidate-sequence-row')).toHaveCount(0)
  const residue = sequence.locator('.sequence-residue').first()
  await residue.hover()
  await expect(sequence.locator('.sequence-map-readout')).toContainText('Residue 1 · Q · -3.5')
  await page.mouse.move(1100, 80)
  await residue.focus()
  await page.keyboard.press('ArrowRight')
  await expect(sequence.locator('.sequence-map-readout')).toContainText('Residue 2 · V · +4.2')

  await sequence.getByRole('button', { name: 'Copy sequence', exact: true }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(run.candidates[0].sequence)
  await sequence.getByRole('button', { name: 'Show sequence', exact: true }).click()
  const details = sequence.locator('.candidate-sequence-details')
  await expect(details).toBeVisible()
  await expect(details.locator('.sequence-block')).toHaveCount(Math.ceil(run.candidates[0].sequence.length / 10))
  for (let offset = 0; offset < run.candidates[0].sequence.length; offset += 10) {
    await expect(details.locator('.sequence-block').nth(offset / 10)).toContainText(run.candidates[0].sequence.slice(offset, offset + 10))
  }
  await expect(sequence.getByRole('button', { name: 'Copy sequence', exact: true })).toHaveCount(1)
  await page.screenshot({ path: testInfo.outputPath('compact-sequence.png'), fullPage: true })
  await sequence.getByRole('button', { name: 'Hide sequence', exact: true }).click()
  await expect(details).toHaveCount(0)
})

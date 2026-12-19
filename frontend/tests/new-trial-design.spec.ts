import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const candidatePdb = await readFile(new URL('../../data/targets/1ALU.pdb', import.meta.url), 'utf8')
const complexPdb = await readFile(new URL('../../data/targets/1B09.pdb', import.meta.url), 'utf8')
const molecularCandidate = (id: string, confidence: number) => ({
  design_id: id, sequence: 'QVQLVESGGGLVQAGGSLRLSCAAS', length: 23, modality: 'nanobody',
  target_iptm: confidence, selectivity_margin: 0.3, flags: [], interferents: [],
  structure: { url: `/structures/${id}.pdb`, format: 'pdb', source: 'tamarind', method: 'Boltz-2', kind: 'complex', label: `${id} predicted complex` },
})

async function mockStructures(page: Page) {
  const requests: string[] = []
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'round-viewer-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    if (path === '/result/round-viewer-run') return route.fulfill({ json: {
      run_id: 'round-viewer-run', request: 'Compare returned proteins in a new trial', state: 'done', stage: null,
      use_fixtures: false, stages: { design: { status: 'done', detail: 'BoltzGen completed' } },
      identified_target: { name: 'Test target', pdb_id: '1ALU' },
      candidates: [molecularCandidate('C-05', 0.82), molecularCandidate('C-07', 0.91)],
    } })
    if (path === '/structures/C-05.pdb') return route.fulfill({ body: candidatePdb, contentType: 'text/plain' })
    if (path === '/structures/C-07.pdb') return route.fulfill({ body: complexPdb, contentType: 'text/plain' })
    return route.abort()
  })
  return requests
}

async function openRound(page: Page) {
  await page.goto('/#history/protein')
  await page.getByRole('button', { name: 'New trial', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New design round', exact: true })).toBeVisible()
}

const capture = (page: Page, name: string) => page.screenshot({ path: `/tmp/biosensor-round-v2-${name}.png`, animations: 'disabled' })

test.beforeEach(async ({ page }) => {
  await page.route('**://127.0.0.1:8000/**', route => route.abort())
  await page.route('**://localhost:8000/**', route => route.abort())
})

test('new round dropdowns support keyboard selection, Escape, and outside dismissal', async ({ page }) => {
  await openRound(page)
  const form = page.getByRole('region', { name: 'New design round', exact: true })
  await expect(form.locator('select')).toHaveCount(0)
  await expect(form.getByRole('combobox')).toHaveCount(5)
  const fade = await page.locator('.route-content:not(.route-leaving) .lab-body').evaluate(element => getComputedStyle(element).maskImage)
  expect(fade).toContain('linear-gradient')
  expect(fade.match(/rgba\(0, 0, 0, 0\)/g), 'Both edges fade to transparent').toHaveLength(2)
  await expect(page.locator('.route-content:not(.route-leaving) .lab-footer')).toHaveCSS('border-top-width', '0px')
  const samples = form.getByRole('combobox', { name: 'Samples per channel', exact: true })
  await expect(samples).toContainText('5 samples')
  await samples.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(samples).toContainText('10 samples')
  await expect(samples).toBeFocused()
  await expect(page.getByRole('listbox')).toHaveCount(0)

  await samples.press('ArrowUp')
  await page.keyboard.press('Home')
  await page.keyboard.press('Escape')
  await expect(samples).toContainText('10 samples')
  await expect(samples).toBeFocused()
  await expect(page.getByRole('listbox')).toHaveCount(0)

  const readout = form.getByRole('combobox', { name: 'Readout', exact: true })
  await readout.click()
  await page.getByRole('option', { name: /^Fluorescence intensity/ }).click()
  await expect(readout).toContainText('Fluorescence intensity')
  await form.getByRole('combobox', { name: 'Equipment', exact: true }).click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await form.getByRole('textbox', { name: 'Experiment objective', exact: true }).click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await capture(page, 'form-desktop')
})

test('selecting a protein updates the returned 3D model and persists it into the new experiment', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const requests = await mockStructures(page)
  await openRound(page)
  const protein = page.getByRole('combobox', { name: 'Protein to test', exact: true })
  const viewer = page.getByRole('region', { name: 'New design round', exact: true }).locator('.structure-viewer')
  await expect(protein).toContainText('C-07')
  await expect(viewer).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await expect(viewer).toHaveAttribute('data-source', /\/structures\/C-07.pdb$/)
  expect(Number(await viewer.getAttribute('data-chains'))).toBeGreaterThan(1)
  const initialModel = await viewer.locator('canvas').screenshot()
  await capture(page, 'protein-c07-desktop')
  await protein.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await capture(page, 'protein-dropdown-desktop')
  await page.getByRole('option', { name: /C-05/ }).click()
  await expect(protein).toContainText('C-05')
  await expect(viewer).toHaveAttribute('data-source', /\/structures\/C-05.pdb$/)
  await expect(viewer).toHaveAttribute('data-state', 'ready')
  expect(Number(await viewer.getAttribute('data-atoms'))).toBeGreaterThan(1000)
  const details = page.getByRole('complementary', { name: 'C-05 protein details', exact: true })
  await expect(details.locator('.trial-protein-evidence > div').filter({ hasText: 'Structure confidence' }).locator('dd')).toContainText('82')
  await details.getByRole('button', { name: 'View full sequence', exact: true }).click()
  expect((await details.locator('.trial-protein-sequence-code').textContent())?.replace(/\s/g, '')).toBe(molecularCandidate('C-05', 0.82).sequence)
  const changedModel = await viewer.locator('canvas').screenshot()
  expect(changedModel.equals(initialModel), 'Choosing a different protein changes the actual molecular render').toBe(false)
  await capture(page, 'protein-c05-desktop')
  await page.getByRole('button', { name: 'Expand protein structure', exact: true }).click()
  await expect(page.getByRole('dialog').locator('.structure-viewer')).toHaveAttribute('data-source', /\/structures\/C-05.pdb$/)
  await expect(page.getByRole('dialog').locator('.structure-viewer')).toHaveAttribute('data-state', 'ready')
  await capture(page, 'expanded-protein-desktop')
  await page.getByRole('button', { name: 'Close expanded protein structure', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('biosensor-lab-v1:protein') || '{}'))
  expect((await saved()).trialDraft.candidate).toBe('C-05')
  await page.reload()
  await page.getByRole('button', { name: 'New trial', exact: true }).click()
  await expect(protein).toContainText('C-05')
  await expect(viewer).toHaveAttribute('data-source', /\/structures\/C-05.pdb$/)
  await expect(viewer).toHaveAttribute('data-state', 'ready')
  await page.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(page).toHaveURL(/#runner\/protein$/)
  await expect(page.locator('.lab-definition')).toContainText('C-05')
  expect((await saved()).run.candidate).toBe('C-05')
  expect((await saved()).rounds[0].candidate).toBe('C-05')
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('biosensor-projects-v1') || '[]').find((project: { id: string }) => project.id === 'protein')?.candidate)).toBe('C-05')
  await page.reload()
  await expect(page.locator('.lab-definition')).toContainText('C-05')
  expect(requests).toContain('/structures/C-05.pdb')
  expect(requests).toContain('/structures/C-07.pdb')
  expect(requests.filter(path => path.startsWith('/structure/'))).toEqual([])
  expect(errors).toEqual([])
})

test('mobile protein and parameter menus stay within the viewport while the footer remains usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockStructures(page)
  await openRound(page)
  const form = page.getByRole('region', { name: 'New design round', exact: true })
  const viewer = form.locator('.structure-viewer')
  await expect(viewer).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await viewer.scrollIntoViewIfNeeded()
  await capture(page, 'protein-mobile')
  for (const label of ['Protein to test', 'Samples per channel', 'Readout', 'Equipment']) {
    const control = form.getByRole('combobox', { name: label, exact: true })
    await control.scrollIntoViewIfNeeded()
    await control.click()
    const menu = page.getByRole('listbox')
    await expect(menu).toBeVisible()
    const bounds = await menu.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x, `${label} menu left edge`).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width, `${label} menu right edge`).toBeLessThanOrEqual(391)
    expect(bounds!.y, `${label} menu top edge`).toBeGreaterThanOrEqual(0)
    expect(bounds!.y + bounds!.height, `${label} menu bottom edge`).toBeLessThanOrEqual(845)
    expect(await menu.evaluate(element => element.closest('.lab-body') === null), 'Menu escapes the scrolling content').toBe(true)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    if (label === 'Protein to test' || label === 'Readout') await capture(page, `${label === 'Readout' ? 'readout' : 'protein'}-dropdown-mobile`)
    await page.keyboard.press('Escape')
    await expect(control).toBeFocused()
  }
  await form.getByRole('textbox', { name: 'Sample ID', exact: true }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Go', exact: true })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Go', exact: true })).toBeEnabled()
  await capture(page, 'parameters-mobile')
  await page.setViewportSize({ width: 960, height: 720 })
  await page.locator('.route-content:not(.route-leaving) .lab-body').evaluate(element => { element.scrollTop = 0 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  expect(await page.locator('.workspace').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await capture(page, 'form-960')
  await viewer.scrollIntoViewIfNeeded()
  const [modelBox, experimentBox] = await Promise.all([
    viewer.boundingBox(), form.getByRole('heading', { name: 'Shape the experiment', exact: true }).boundingBox(),
  ])
  expect(modelBox!.y, 'Compact layouts put the protein preview before experiment settings').toBeLessThan(experimentBox!.y)
  await capture(page, 'protein-960')
})

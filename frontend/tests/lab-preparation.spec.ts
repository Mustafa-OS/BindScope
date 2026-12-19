import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const browserErrors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  browserErrors.set(page, errors)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**://127.0.0.1:8000/**', route => route.abort())
  await page.route('**://localhost:8000/**', route => route.abort())
})

test.afterEach(async ({ page }) => {
  expect(browserErrors.get(page), 'No unhandled browser errors').toEqual([])
})

async function selectCandidate(page: Page, id: string) {
  await page.goto('/#candidates/protein')
  await page.getByRole('button', { name: `Inspect ${id}`, exact: true }).click()
  await page.getByRole('button', { name: 'Select candidate', exact: true }).click()
}

async function exportDna(page: Page) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export DNA (.fasta)', exact: true }).click()
  const file = await pending
  const contents = await readFile((await file.path())!, 'utf8')
  const [header, ...lines] = contents.trim().split('\n')
  return { filename: file.suggestedFilename(), header, sequence: lines.join('') }
}

async function selectReader(page: Page, name: string) {
  await page.getByRole('combobox', { name: 'Available reader', exact: true }).click()
  await page.getByRole('option', { name, exact: true }).click()
}

// A separate standard genetic-code fixture verifies the exported DNA preserves
// the displayed protein, instead of only checking the adapter's own length math.
const geneticCode: Record<string, string> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L', TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*', TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L', CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q', CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M', ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K', AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V', GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E', GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
}
const translate = (dna: string) => (dna.match(/.{3}/g) ?? []).map(codon => geneticCode[codon]).join('').replace(/\*$/, '')

async function displayedSequence(page: Page) {
  return (await page.locator('.preparation-sequence-panel .preparation-sequence-line > span:last-child').allTextContents()).join('')
}

test('reviews and downloads labelled demo DNA that encodes the displayed example protein', async ({ page }) => {
  await selectCandidate(page, 'C-05')
  await expect(page.getByRole('heading', { name: 'Review DNA sequence' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'DNA sequence', exact: true })).toHaveAttribute('aria-selected', 'true')
  const shownDna = await displayedSequence(page)
  const exported = await exportDna(page)
  expect(exported.filename).toMatch(/C-05.*\.fasta$/)
  expect(exported.header).toMatch(/^>.*C-05/)
  expect(exported.header).toMatch(/demo|illustrative/i)
  expect(exported.sequence).toMatch(/^[ACGT]+$/)
  expect(exported.sequence.length % 3).toBe(0)
  expect(exported.sequence).toBe(shownDna)

  await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
  const shownProtein = await displayedSequence(page)
  expect(translate(exported.sequence)).toBe(shownProtein)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Review DNA sequence' })).toBeVisible()
})

test('the circular map keeps clicked and keyboard-selected DNA regions aligned with their protein residues', async ({ page }) => {
  await selectCandidate(page, 'C-05')
  const map = page.getByRole('slider', { name: 'Sequence map position', exact: true })
  await expect(map).toBeVisible()
  const fullDna = await displayedSequence(page)

  async function expectWindow(from: number, to: number) {
    await expect(map).toHaveAttribute('aria-valuetext', `Bases ${from} to ${to} of ${fullDna.length}`)
    const windowDna = (await page.locator('.sequence-codon code').allTextContents()).join('')
    const windowProtein = (await page.locator('.sequence-residue').allTextContents()).join('')
    expect(windowDna).toBe(fullDna.slice(from - 1, to))
    expect(windowProtein).toBe(translate(windowDna))
  }

  await expectWindow(1, 30)
  await expect(page.getByRole('button', { name: 'Previous sequence region', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Next sequence region', exact: true }).click()
  await expectWindow(31, 60)

  // Pick a base on the SVG itself; its coordinates must select the same DNA
  // region represented by the codon strip rather than just change a highlight.
  await page.locator('.sequence-map-bases path').nth(100).click()
  await expectWindow(91, 120)
  await map.focus()
  await page.keyboard.press('ArrowRight')
  await expectWindow(121, 150)
  await page.keyboard.press('End')
  const lastStart = Math.floor((fullDna.length - 1) / 30) * 30 + 1
  await expectWindow(lastStart, fullDna.length)
  await expect(page.getByRole('button', { name: 'Next sequence region', exact: true })).toBeDisabled()
  await page.keyboard.press('Home')
  await expectWindow(1, 30)

  await page.getByText('View full sequence', { exact: true }).click()
  await expect(page.locator('.sequence-full')).toHaveAttribute('open', '')
  expect(await displayedSequence(page)).toBe(fullDna)
})

test('sequence detail and coordinate navigation preserve aligned DNA and reject invalid bases', async ({ page }) => {
  await selectCandidate(page, 'C-05')
  const fullDna = await displayedSequence(page)
  const map = page.getByRole('slider', { name: 'Sequence map position', exact: true })
  const fewer = page.getByRole('button', { name: 'Show fewer bases', exact: true })
  const more = page.getByRole('button', { name: 'Show more bases', exact: true })
  const jump = page.getByLabel('Jump to base', { exact: true })
  const go = page.getByRole('button', { name: 'Go to base', exact: true })

  async function expectRegion(from: number, to: number) {
    await expect(map).toHaveAttribute('aria-valuetext', `Bases ${from} to ${to} of ${fullDna.length}`)
    const dna = (await page.locator('.sequence-codon code').allTextContents()).join('')
    const protein = (await page.locator('.circular-sequence .sequence-residue').allTextContents()).join('')
    expect(dna).toBe(fullDna.slice(from - 1, to))
    expect(protein).toBe(translate(dna))
  }

  await fewer.click()
  await expectRegion(1, 15)
  await expect(fewer).toBeDisabled()
  await more.click()
  await expectRegion(1, 30)
  await more.click()
  await expectRegion(1, 60)
  await expect(more).toBeDisabled()

  await jump.fill('101')
  await go.click()
  await expectRegion(61, 120)
  await fewer.click()
  await expectRegion(91, 120)
  await jump.fill('101')
  await jump.press('Enter')
  await expectRegion(91, 120)

  for (const invalid of ['0', String(fullDna.length + 1), '2.5', '']) {
    await jump.fill(invalid)
    await go.click()
    await expect(page.getByRole('alert')).toHaveText(`Enter a base from 1 to ${fullDna.length}.`)
    await expect(jump).toHaveAttribute('aria-invalid', 'true')
    await expectRegion(91, 120)
  }

  await jump.fill(String(fullDna.length))
  await go.click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expectRegion(Math.floor((fullDna.length - 1) / 30) * 30 + 1, fullDna.length)
  await fewer.click()
  await page.getByRole('button', { name: 'Reset sequence view', exact: true }).click()
  await expectRegion(1, 30)
  await expect(jump).toHaveValue('')
  await expect(page.getByRole('group', { name: 'Sequence detail level' }).locator('output')).toHaveText('30 bp')
})

test('ring hover previews exact base pairs, clicking pins them, and dragging keeps DNA aligned without a focus box', async ({ page }) => {
  await selectCandidate(page, 'C-05')
  const fullDna = await displayedSequence(page)
  const map = page.getByRole('slider', { name: 'Sequence map position', exact: true })
  const details = page.getByLabel('Base pair details', { exact: true })
  const complement: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G' }
  await expect(page.getByRole('button', { name: 'Expand', exact: true })).toHaveCount(0)
  await expect(page.getByText('CODING FRAGMENT', { exact: true })).toHaveCount(0)
  await expect(page.locator('.preparation-heading')).not.toContainText('PREPARE /')
  await expect(page.locator('.preparation-heading')).not.toContainText('Illustrative demo DNA')

  async function expectPair(index: number) {
    const codonStart = Math.floor(index / 3) * 3
    const codon = fullDna.slice(codonStart, codonStart + 3)
    await expect(details.locator('.sequence-base-position')).toHaveText(`Base ${index + 1}`)
    await expect(details.locator('.sequence-base-pair')).toHaveText(`${fullDna[index]}–${complement[fullDna[index]]}`)
    await expect(details.getByText(codon, { exact: true })).toBeVisible()
    await expect(details.getByText(`${geneticCode[codon]} · ${Math.floor(index / 3) + 1}`, { exact: true })).toBeVisible()
  }

  await page.locator('.sequence-map-bases path').nth(100).hover()
  await expectPair(100)
  await expect(page.getByRole('tooltip')).toContainText('Base 101')
  await expect(map).toHaveAttribute('aria-valuetext', `Bases 1 to 30 of ${fullDna.length}`)
  await page.locator('.sequence-map-bases path').nth(100).click()
  await expect(map).toHaveAttribute('aria-valuetext', `Bases 91 to 120 of ${fullDna.length}`)
  await expect(map).toHaveAttribute('data-keyboard-focus', 'false')
  expect(await map.evaluate(element => getComputedStyle(element).outlineStyle)).toBe('none')
  expect(await page.locator('.preparation-sequence-panel').evaluate(element => getComputedStyle(element).outlineStyle)).toBe('none')
  await page.getByRole('heading', { name: 'Review DNA sequence' }).hover()
  await expectPair(100)
  await expect(page.getByRole('tooltip')).toHaveCount(0)

  // Exercise the ring's actual hit testing and pointer capture rather than
  // programmatically changing the selected region.
  await map.scrollIntoViewIfNeeded()
  async function basePoint(index: number) {
    return page.locator('.sequence-map-bases path').nth(index).evaluate(element => {
      const path = element as SVGPathElement
      const position = path.getPointAtLength(path.getTotalLength() / 2)
      const screen = new DOMPoint(position.x, position.y).matrixTransform(path.getScreenCTM()!)
      return { x: screen.x, y: screen.y }
    })
  }
  const start = await basePoint(100)
  const end = await basePoint(210)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
  await expectPair(210)
  await expect(map).toHaveAttribute('aria-valuetext', `Bases 211 to 240 of ${fullDna.length}`)
  const regionDna = (await page.locator('.sequence-codon code').allTextContents()).join('')
  expect(regionDna).toBe(fullDna.slice(210, 240))
  expect((await page.locator('.circular-sequence .sequence-residue').allTextContents()).join('')).toBe(translate(regionDna))

  await map.press('ArrowRight')
  await expect(map).toHaveAttribute('data-keyboard-focus', 'true')
  await expect(map).toHaveAttribute('aria-valuetext', `Bases 241 to 270 of ${fullDna.length}`)
})

test('desktop DNA uses a large map and readable sequence detail without horizontal page overflow', async ({ page }) => {
  await selectCandidate(page, 'C-05')
  const map = page.getByRole('slider', { name: 'Sequence map position', exact: true })
  await expect(map).toBeVisible()
  expect((await map.boundingBox())!.width).toBeGreaterThanOrEqual(460)
  expect((await page.getByLabel('Sequence map details', { exact: true }).boundingBox())!.width).toBeGreaterThanOrEqual(310)
  expect(await page.locator('.sequence-codon code').first().evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16)

  const canvas = (await page.locator('.sequence-map-canvas').boundingBox())!
  const tools = (await page.locator('.sequence-explorer-tools').boundingBox())!
  expect(Math.abs(canvas.x + canvas.width - tools.x - tools.width), 'Viewer controls sit at its right edge').toBeLessThanOrEqual(16)
  expect(Math.abs(canvas.y + canvas.height - tools.y - tools.height), 'Viewer controls sit at its bottom edge').toBeLessThanOrEqual(16)
  await expect(page.getByText('Sequence explorer', { exact: true })).toHaveCount(0)
  await expect(page.locator('.preparation-page')).not.toContainText('Hover to inspect a base pair')
  await expect(page.locator('.preparation-page')).not.toContainText('Arrow keys move between regions')
  expect(await page.locator('.preparation-page .lab-body').evaluate(element => getComputedStyle(element).scrollbarWidth)).toBe('none')
  expect(await page.locator('.sequence-codon-scroll').evaluate(element => getComputedStyle(element).scrollbarWidth)).toBe('none')

  await page.setViewportSize({ width: 1024, height: 768 })
  await expect.poll(() => page.locator('.route-content:not(.route-leaving) .lab-body').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await expect(page.getByRole('button', { name: 'Continue to setup', exact: true })).toBeInViewport()
})

test('saves setup progress, browses all preparation phases, and keeps a newly selected protein separate', async ({ page }) => {
  await selectCandidate(page, 'C-05')
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  await page.getByLabel('Sample ID', { exact: true }).fill('PREP-C05')
  await page.getByLabel('Batch', { exact: true }).fill('LOT-12')
  await page.getByLabel('What are you testing?', { exact: true }).fill('Compare target response across the reference panel')
  await page.getByRole('radio', { name: /Electrochemical/ }).check()
  await selectReader(page, 'Potentiostat')

  const summary = page.getByRole('complementary', { name: 'Experiment summary' })
  for (const value of ['C-05', 'PREP-C05', 'LOT-12', 'Electrochemical', 'µA', 'Potentiostat']) {
    await expect(summary).toContainText(value)
  }
  const planButton = page.getByRole('button', { name: 'View lab plan', exact: true })
  const planLink = page.getByRole('navigation', { name: 'Lab preparation', exact: true }).getByRole('button', { name: /Grow & test/ })
  for (const label of ['Sample ID', 'Batch', 'What are you testing?']) {
    const input = page.getByLabel(label, { exact: true })
    const value = await input.inputValue()
    await input.fill('   ')
    await expect(planButton).toBeDisabled()
    await expect(planLink).toBeDisabled()
    await input.fill(value)
    await expect(planButton).toBeEnabled()
    await expect(planLink).toBeEnabled()
  }

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Set up your experiment' })).toBeVisible()
  await expect(page.getByLabel('Sample ID', { exact: true })).toHaveValue('PREP-C05')
  await expect(page.getByLabel('Batch', { exact: true })).toHaveValue('LOT-12')
  await expect(page.getByLabel('What are you testing?', { exact: true })).toHaveValue('Compare target response across the reference panel')
  await expect(page.getByRole('radio', { name: /Electrochemical/ })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Available reader', exact: true })).toHaveText('Potentiostat')
  for (const value of ['PREP-C05', 'LOT-12', 'Electrochemical', 'Potentiostat']) await expect(summary).toContainText(value)
  await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'From DNA to tested protein' })).toBeVisible()
  await expect(page.getByText('Stage order', { exact: true })).toBeVisible()
  await expect(page.getByText('Planned time', { exact: true })).toHaveCount(0)
  const stages = page.getByRole('navigation', { name: 'Preparation stages' })
  for (const title of ['Experimental setup', 'Grow & express', 'Harvest & purify', 'Test & compare']) {
    await stages.getByRole('button', { name: new RegExp(title) }).click()
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  }
  await selectCandidate(page, 'C-07')
  await expect(page.getByRole('heading', { name: 'Review DNA sequence' })).toBeVisible()
  const exported = await exportDna(page)
  expect(exported.header).toContain('C-07')
  expect(exported.header).not.toContain('C-05')
})

test('the reader dropdown supports keyboard selection and dismisses without changing an uncommitted choice', async ({ page }) => {
  await selectCandidate(page, 'C-05')
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  const reader = page.getByRole('combobox', { name: 'Available reader', exact: true })
  const menu = page.getByRole('listbox')
  const option = (name: string) => page.getByRole('option', { name, exact: true })
  await expect(reader).toHaveText('Shared lab reader')
  await reader.focus()
  await reader.press('Enter')
  await expect(reader).toHaveAttribute('aria-expanded', 'true')
  await expect(option('Shared lab reader')).toHaveAttribute('aria-selected', 'true')
  await reader.press('ArrowDown')
  await expect(reader).toHaveAttribute('aria-activedescendant', (await option('Plate reader').getAttribute('id'))!)
  await reader.press('Enter')
  await expect(reader).toHaveText('Plate reader')
  await expect(reader).toHaveAttribute('aria-expanded', 'false')
  await expect(menu).toBeHidden()

  await reader.press('Space')
  await reader.press('End')
  await expect(reader).toHaveAttribute('aria-activedescendant', (await option('Potentiostat').getAttribute('id'))!)
  await reader.press('Escape')
  await expect(reader).toHaveAttribute('aria-expanded', 'false')
  await expect(reader).toHaveText('Plate reader')
  await expect(reader).toBeFocused()

  await reader.click()
  await reader.press('Home')
  await expect(reader).toHaveAttribute('aria-activedescendant', (await option('Shared lab reader').getAttribute('id'))!)
  await reader.press('Enter')
  await expect(reader).toHaveText('Shared lab reader')
  await reader.click()
  await page.getByRole('heading', { name: 'Sample & objective', exact: true }).click()
  await expect(reader).toHaveAttribute('aria-expanded', 'false')
  await expect(reader).toHaveText('Shared lab reader')
  await reader.click()
  await reader.press('Tab')
  await expect(reader).toHaveAttribute('aria-expanded', 'false')
  await expect(menu).toBeHidden()

  await selectReader(page, 'Potentiostat')
  await expect(page.getByRole('complementary', { name: 'Experiment summary' })).toContainText('Potentiostat')
})

function makeRun(planCandidate = 'C-05') {
  return {
    run_id: 'preparation-run', request: 'Preparation test', state: 'done', stage: null,
    stages: {}, use_fixtures: false, identified_target: { name: 'Example target' },
    candidates: ['C-05', 'C-07'].map((id, i) => ({
      design_id: id, sequence: i === 0 ? 'MKTAAA' : 'MNNG', length: i === 0 ? 6 : 4,
      modality: 'nanobody', target_iptm: 0.8, interferents: [], selectivity_margin: 0.3, flags: [],
    })),
    plan_source: 'Adaption test model',
    protocol: {
      design_id: planCandidate, goal: `Make and evaluate ${planCandidate}`,
      stages: [{ n: 1, name: 'Model-specific preparation', equipment: ['Model equipment'], consumables: ['Model reagent'], checkpoint: 'Model-specific checkpoint', duration_hours: 1, wait_days: 0 }],
      controls: [], safety_notes: [],
    },
  }
}

function makeMultiStageRun() {
  const run = makeRun()
  return {
    ...run,
    protocol: {
      ...run.protocol,
      stages: [
        { n: 1, name: 'Review the selected construct', description: 'Confirm the candidate-specific source record.', actions: ['Match C-05 to the approved record'], equipment: ['Record workstation'], consumables: ['C-05 source record'], checkpoint: 'C-05 identity is confirmed', duration_hours: 2, wait_days: 0 },
        { n: 2, name: 'Inspect the recovered sample', description: 'Review the recorded sample quality.', actions: ['Compare the sample record with the acceptance notes'], equipment: ['Quality reader'], consumables: ['C-05 sample record'], checkpoint: 'Sample quality is recorded', duration_hours: 3, wait_days: 1 },
        { n: 3, name: 'Compare the recorded results', description: 'Review the target and reference response together.', actions: ['Review the paired response table'], equipment: ['Analysis workstation'], consumables: ['C-05 result table'], checkpoint: 'The comparison is ready for review', duration_hours: 1, wait_days: 0 },
      ],
      controls: ['Model reference record'],
      safety_notes: ['Review the supplied plan before use'],
    },
  }
}

async function mockRun(page: Page, planCandidate = 'C-05') {
  await page.addInitScript(() => {
    localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'preparation-run' } }))
  })
  await page.route('**://127.0.0.1:8000/result/preparation-run', route => route.fulfill({ json: makeRun(planCandidate) }))
}

test('uses the selected live protein sequence and its matching model plan', async ({ page }) => {
  await mockRun(page)
  await selectCandidate(page, 'C-05')
  await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
  await expect.poll(() => displayedSequence(page)).toBe('MKTAAA')
  const exported = await exportDna(page)
  expect(translate(exported.sequence)).toBe('MKTAAA')
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
  await page.getByRole('navigation', { name: 'Preparation stages' }).getByRole('button', { name: /Model-specific preparation/ }).click()
  await expect(page.getByRole('heading', { name: 'Model-specific preparation', exact: true })).toBeVisible()
  await expect(page.locator('.preparation-checkpoint')).toContainText('Model-specific checkpoint')
  await expect(page.getByText('Model equipment', { exact: true })).toBeVisible()
})

test('browses and exports the actual model stages without leaking content from another stage or candidate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1024, height: 768 })
  await mockRun(page)
  const run = makeMultiStageRun()
  await page.route('**://127.0.0.1:8000/result/preparation-run', route => route.fulfill({ json: run }))
  await selectCandidate(page, 'C-05')
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  await page.getByRole('button', { name: 'View lab plan', exact: true }).click()

  const stages = page.getByRole('navigation', { name: 'Preparation stages', exact: true })
  const details = page.getByRole('complementary', { name: 'Stage details', exact: true })
  const stageButton = (index: number) => stages.getByRole('button', { name: new RegExp(run.protocol.stages[index].name) })
  async function expectStage(index: number) {
    const selected = run.protocol.stages[index]
    await expect(stageButton(index)).toHaveAttribute('aria-current', 'step')
    await expect(stageButton(index)).toHaveAttribute('aria-expanded', 'true')
    await expect(details.getByRole('heading', { name: selected.name, exact: true })).toBeVisible()
    await expect(details.locator('.preparation-checkpoint')).toContainText(selected.checkpoint)
    for (const [position, stage] of run.protocol.stages.entries()) {
      await expect(stageButton(position)).toBeVisible()
      for (const content of [stage.description, ...stage.actions, ...stage.equipment, ...stage.consumables]) {
        if (position === index) await expect(details.getByText(content, { exact: true })).toBeVisible()
        else await expect(details.getByText(content, { exact: true })).toHaveCount(0)
      }
    }
  }

  await expect(details).toBeHidden()
  await expect(page.getByText('Planned time', { exact: true })).toBeVisible()
  const chart = page.locator('.grow-test-chart')
  await expect(chart).toHaveAttribute('data-timeline-mode', 'time')
  await expect(chart).toHaveAttribute('data-timeline-extent', '30')
  // The model supplies 2h, then 3h work + 24h wait, then 1h. Measure the
  // rendered bars independently of the timeline helper's own calculations.
  for (const [position, [start, end]] of [[0, 2], [2, 29], [29, 30]].entries()) {
    const row = stageButton(position)
    const bar = row.locator('.grow-test-bar')
    await expect(bar).toHaveAttribute('data-start', String(start))
    await expect(bar).toHaveAttribute('data-end', String(end))
    const trackBounds = (await row.locator('.grow-test-track').boundingBox())!
    const barBounds = (await bar.boundingBox())!
    expect(Math.abs((barBounds.x - trackBounds.x) / trackBounds.width - start / 30)).toBeLessThan(0.01)
    expect(Math.abs(barBounds.width / trackBounds.width - (end - start) / 30)).toBeLessThan(0.01)
  }
  const waiting = stageButton(1).locator('.grow-test-segment.is-wait')
  await expect(waiting).toHaveAttribute('data-start', '5')
  await expect(waiting).toHaveAttribute('data-end', '29')
  const waitBounds = (await waiting.boundingBox())!
  const waitTrack = (await stageButton(1).locator('.grow-test-track').boundingBox())!
  expect(Math.abs(waitBounds.width / waitTrack.width - 24 / 30)).toBeLessThan(0.01)
  await expect(page.getByRole('button', { name: 'Previous preparation stage', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Next preparation stage', exact: true })).toHaveCount(0)
  await stageButton(0).click()
  await expectStage(0)
  await stageButton(0).focus()
  await page.keyboard.press('ArrowLeft')
  await expectStage(0)
  await page.keyboard.press('ArrowRight')
  await expectStage(1)
  await expect(stageButton(1)).toBeFocused()
  await page.keyboard.press('End')
  await expectStage(2)
  await expect(stageButton(2)).toBeFocused()
  await expect(stageButton(2)).toBeInViewport()
  await expect(page.getByText('Model reference record', { exact: true })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expectStage(2)
  await page.keyboard.press('Home')
  await expectStage(0)
  await expect(stageButton(0)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expectStage(1)
  await page.keyboard.press('ArrowUp')
  await expectStage(0)
  await stageButton(2).click()
  await details.getByRole('button', { name: 'Close stage details', exact: true }).click()
  await expect(details).toBeHidden()
  await expect(stageButton(2)).toBeFocused()
  await expect(stageButton(2)).toHaveAttribute('aria-expanded', 'false')
  for (const stage of run.protocol.stages) await expect(stages.getByRole('button', { name: new RegExp(stage.name) })).toBeVisible()
  await stageButton(2).press('Space')
  await expectStage(2)
  await page.reload()
  await expect(details).toBeHidden()
  await stageButton(2).press('Enter')
  await expectStage(2)

  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export plan', exact: true }).click()
  const file = await pending
  const contents = await readFile((await file.path())!, 'utf8')
  expect(file.suggestedFilename()).toBe('C-05-lab-plan.txt')
  expect(contents).toContain('Lab plan · C-05')
  expect(contents).toContain(run.protocol.goal)
  expect(contents).toContain('Model reference record')
  expect(contents).toContain('Review the supplied plan before use')
  for (const stage of run.protocol.stages) {
    for (const content of [stage.name, stage.description, ...stage.actions, ...stage.equipment, ...stage.consumables, stage.checkpoint]) expect(contents).toContain(content)
  }
  expect(contents).not.toContain('Demo preview')
  expect(contents).not.toContain('Grow & express')

  await selectCandidate(page, 'C-07')
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
  await page.getByRole('navigation', { name: 'Preparation stages' }).getByRole('button', { name: /Experimental setup/ }).click()
  await expect(page.getByRole('heading', { name: 'Experimental setup', exact: true })).toBeVisible()
  for (const stage of run.protocol.stages) {
    for (const content of [stage.name, ...stage.actions, ...stage.equipment, ...stage.consumables, stage.checkpoint]) await expect(page.getByText(content, { exact: true })).toHaveCount(0)
  }
})

test('a model with incomplete timing shows stage order without inventing a schedule', async ({ page }) => {
  await mockRun(page)
  const run = makeMultiStageRun()
  const incomplete = {
    ...run,
    protocol: {
      ...run.protocol,
      stages: run.protocol.stages.map((stage, index) => {
        if (index !== 1) return stage
        const { duration_hours: omitted, ...withoutDuration } = stage
        void omitted
        return withoutDuration
      }),
    },
  }
  await page.route('**://127.0.0.1:8000/result/preparation-run', route => route.fulfill({ json: incomplete }))
  await selectCandidate(page, 'C-05')
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
  await expect(page.getByText('Stage order', { exact: true })).toBeVisible()
  await expect(page.getByText('Planned time', { exact: true })).toHaveCount(0)
  await expect(page.locator('.grow-test-chart')).toHaveAttribute('data-timeline-mode', 'order')
  await expect(page.locator('.grow-test-chart')).toHaveAttribute('data-timeline-extent', '3')
  await expect(page.locator('.grow-test-segment.is-work, .grow-test-segment.is-wait')).toHaveCount(0)
  const stages = page.getByRole('navigation', { name: 'Preparation stages' })
  for (const stage of run.protocol.stages) await expect(stages.getByRole('button', { name: new RegExp(stage.name) })).toBeVisible()
  await stages.getByRole('button', { name: new RegExp(run.protocol.stages[1].name) }).click()
  const details = page.getByRole('complementary', { name: 'Stage details' })
  await expect(details.getByText(run.protocol.stages[1].checkpoint, { exact: true })).toBeVisible()
  await details.locator('summary').filter({ hasText: 'Stage parameters' }).click()
  await expect(details).toContainText('1 days')
  await expect(details).not.toContainText('3 hours')
})

test('protein sequence exposes readable residue tiles and their actual coding positions', async ({ page }) => {
  await mockRun(page)
  await selectCandidate(page, 'C-05')
  await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
  const lysine = page.getByRole('button', { name: 'Residue 2: K (Lysine)', exact: true })
  const details = page.getByLabel('Protein residue details', { exact: true })
  await lysine.hover()
  await expect(details).toHaveAttribute('data-selected-position', '2')
  await expect(details.locator('.protein-residue-name')).toHaveText('Lysine')
  await expect(details.getByText('AAA', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Residue 1: M (Methionine)', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(lysine).toBeFocused()
  await expect(details).toHaveAttribute('data-selected-position', '2')
  expect(await displayedSequence(page)).toBe('MKTAAA')

  const icon = details.locator('.protein-residue-identity > strong')
  const colors: string[] = []
  for (const [position, letter, name] of [[1, 'M', 'Methionine'], [2, 'K', 'Lysine']] as const) {
    const tile = page.getByRole('button', { name: `Residue ${position}: ${letter} (${name})`, exact: true })
    await tile.click()
    await expect(icon).toHaveText(letter)
    const tileStyle = await tile.evaluate(element => ({ color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor }))
    await expect.poll(() => icon.evaluate(element => getComputedStyle(element).color)).toBe(tileStyle.color)
    expect(tileStyle.background, 'Only the residue letter is coloured in the grid').toBe('rgba(0, 0, 0, 0)')
    expect(await icon.evaluate(element => getComputedStyle(element).backgroundColor), 'Only the residue letter is coloured in the inspector').toBe('rgba(0, 0, 0, 0)')
    colors.push(tileStyle.color)
  }
  expect(colors[0], 'Hydrophobic and hydrophilic residue letters have distinct colours').not.toBe(colors[1])
  await expect(page.locator('.protein-sequence-workspace')).not.toContainText('Hover over a residue')
  await expect(page.locator('.protein-sequence-workspace')).not.toContainText('Use the left and right arrow keys')
})

// Observe actual rendered expansion, rather than assert implementation-specific
// animation timers. Completion is the content reaching its natural height.
async function observeDisclosureOpening(disclosure: Locator) {
  return disclosure.evaluate(async element => {
    const details = element as HTMLDetailsElement
    const summary = details.querySelector('summary')!
    const content = details.querySelector<HTMLElement>('.sequence-disclosure-content')!
    const heights: number[] = []
    return new Promise<{ heights: number[]; target: number; completed: boolean }>(resolve => {
      const finish = (completed: boolean) => {
        clearTimeout(timeout)
        observer.disconnect()
        resolve({ heights, target: content.scrollHeight, completed })
      }
      const observer = new ResizeObserver(() => {
        const height = content.getBoundingClientRect().height
        heights.push(height)
        if (details.open && content.scrollHeight > 0 && height >= content.scrollHeight - 1) finish(true)
      })
      const timeout = setTimeout(() => finish(false), 4000)
      observer.observe(content)
      summary.click()
    })
  })
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`setup and plan disclosures reveal the selected model content with ${reducedMotion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await mockRun(page)
    const run = makeMultiStageRun()
    await page.route('**://127.0.0.1:8000/result/preparation-run', route => route.fulfill({ json: run }))
    await selectCandidate(page, 'C-05')
    await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()

    async function openDisclosure(label: string) {
      const disclosure = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: label }) })
      await disclosure.scrollIntoViewIfNeeded()
      const samples = await observeDisclosureOpening(disclosure)
      expect(samples.completed, `${label} reaches its natural open height`).toBe(true)
      if (reducedMotion === 'no-preference') {
        expect(samples.heights.some(height => height > 1 && height < samples.target - 1), `${label} visibly opens through an intermediate height`).toBe(true)
      }
      await expect(disclosure.locator('summary')).toHaveAttribute('aria-expanded', 'true')
      return disclosure
    }

    const overview = await openDisclosure('Plan overview')
    for (const stage of run.protocol.stages) await expect(overview.getByText(stage.name, { exact: true })).toBeVisible()
    await overview.locator('summary').press('Enter')
    await expect(overview).not.toHaveAttribute('open', '')
    await expect(overview.locator('summary')).toBeFocused()

    await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
    const stages = page.getByRole('navigation', { name: 'Preparation stages' })
    await stages.getByRole('button', { name: new RegExp(run.protocol.stages[0].name) }).click()
    const parameters = await openDisclosure('Stage parameters')
    await expect(parameters).toContainText('2 hours')
    await expect(parameters).toContainText('0 days')
    await parameters.locator('summary').press('Space')
    await expect(parameters).not.toHaveAttribute('open', '')
    await stages.getByRole('button', { name: new RegExp(run.protocol.stages[1].name) }).click()
    const changedParameters = await openDisclosure('Stage parameters')
    await expect(changedParameters).toContainText('3 hours')
    await expect(changedParameters).toContainText('1 days')
    await expect(changedParameters).not.toContainText('2 hours')

    const notes = await openDisclosure('Plan notes')
    await expect(notes).toContainText('Review the supplied plan before use')
    await notes.locator('summary').press('Enter')
    await expect(notes).not.toHaveAttribute('open', '')
  })

  test(`sequence disclosures expand and collapse accessibly with ${reducedMotion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await selectCandidate(page, 'C-05')
    const dna = await displayedSequence(page)
    const disclosure = page.locator('.sequence-full')
    await disclosure.scrollIntoViewIfNeeded()
    const samples = await observeDisclosureOpening(disclosure)
    expect(samples.completed, 'Disclosure reaches its natural open height').toBe(true)
    expect(samples.target).toBeGreaterThan(40)
    if (reducedMotion === 'no-preference') {
      expect(samples.heights.some(height => height > 1 && height < samples.target - 1), 'Opening visibly passes through an intermediate height').toBe(true)
    }
    await expect(disclosure).toHaveAttribute('open', '')
    const summary = disclosure.locator('summary')
    await expect(summary).toHaveAttribute('aria-expanded', 'true')
    expect(await displayedSequence(page)).toBe(dna)

    // Reverse the transition before settling. The final requested state must
    // win, and the same retained sequence content must remain available.
    for (const expanded of [false, true, false, true]) {
      await summary.click({ force: true })
      await expect(summary).toHaveAttribute('aria-expanded', String(expanded))
    }
    await expect(disclosure.locator('.sequence-disclosure-content')).toBeVisible()
    expect(await displayedSequence(page)).toBe(dna)
    await summary.focus()
    await summary.press('Enter')
    await expect(disclosure).not.toHaveAttribute('open', '')
    await expect(summary).toBeFocused()
    await expect(disclosure.locator('.sequence-disclosure-content')).toBeHidden()
    expect(await displayedSequence(page)).toBe(dna)
    await summary.press('Space')
    await expect(disclosure).toHaveAttribute('open', '')

    await page.getByRole('button', { name: 'Next sequence region', exact: true }).click()
    await page.getByRole('button', { name: 'Next sequence region', exact: true }).click()
    await page.getByRole('button', { name: 'Previous sequence region', exact: true }).click()
    await expect(page.getByRole('slider', { name: 'Sequence map position' })).toHaveAttribute('aria-valuetext', `Bases 31 to 60 of ${dna.length}`)
    await expect(page.locator('.sequence-codon-strip')).toHaveCount(1)
    expect((await page.locator('.sequence-codon code').allTextContents()).join('')).toBe(dna.slice(30, 60))
    await expect(page.getByLabel('Base pair details', { exact: true }).locator('.sequence-base-position')).toHaveText('Base 31')

    const composition = page.locator('.sequence-composition')
    await composition.locator('summary').click()
    await expect(composition.locator('summary')).toHaveAttribute('aria-expanded', 'true')
    await expect(composition.locator('li')).toHaveCount(4)
    await composition.locator('summary').press('Enter')
    await expect(composition).not.toHaveAttribute('open', '')

    await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
    const protein = await displayedSequence(page)
    const proteinDisclosure = page.locator('.protein-full-sequence')
    await proteinDisclosure.scrollIntoViewIfNeeded()
    const proteinSamples = await observeDisclosureOpening(proteinDisclosure)
    expect(proteinSamples.completed).toBe(true)
    await expect(proteinDisclosure.locator('summary')).toHaveAttribute('aria-expanded', 'true')
    expect(protein).toBe(translate(dna))
    await proteinDisclosure.locator('summary').press('Enter')
    await expect(proteinDisclosure).not.toHaveAttribute('open', '')
  })
}

test('switches to the selected candidate’s actual 3D coordinates and returns to its sequence', async ({ page }) => {
  await mockRun(page)
  const coordinates = await readFile(new URL('../../data/targets/1ALU.pdb', import.meta.url), 'utf8')
  const original = makeRun()
  const structure = {
    url: '/structures/preparation-C-05.pdb', format: 'pdb', source: 'tamarind',
    method: 'Boltz-2', kind: 'complex', label: 'C-05 predicted complex',
  }
  const result = {
    ...original,
    identified_target: { name: 'Example target', pdb_id: '1B09' },
    candidates: [{ ...original.candidates[0], structure }],
  }
  const targetRequests: string[] = []
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/structure/')) targetRequests.push(request.url()) })
  await page.route('**://127.0.0.1:8000/result/preparation-run', route => route.fulfill({ json: result }))
  await page.route('**://127.0.0.1:8000/structures/preparation-C-05.pdb', route => route.fulfill({ body: coordinates, contentType: 'text/plain' }))
  await selectCandidate(page, 'C-05')
  await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
  await page.getByRole('tab', { name: '3D model', exact: true }).click()
  const model = page.locator('.preparation-page .structure-viewer')
  await expect(model).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await expect(model).toHaveAttribute('data-source', /\/structures\/preparation-C-05.pdb$/)
  expect(Number(await model.getAttribute('data-atoms'))).toBeGreaterThan(1000)
  await expect(model.locator('canvas')).toBeVisible()
  const before = await model.locator('canvas').screenshot()
  await model.focus()
  await page.keyboard.press('ArrowRight')
  const after = await model.locator('canvas').screenshot()
  expect(before.equals(after), 'Rotation changes the rendered molecular coordinates').toBe(false)
  expect(targetRequests, 'The candidate structure takes precedence over a target reference').toEqual([])
  await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Protein sequence', exact: true })).toHaveAttribute('aria-selected', 'true')
  expect(await displayedSequence(page)).toBe('MKTAAA')
})

test('a missing 3D model stays explicitly unavailable without inventing a candidate structure', async ({ page }) => {
  await mockRun(page)
  await selectCandidate(page, 'C-05')
  await page.getByRole('tab', { name: '3D model', exact: true }).click()
  await expect(page.locator('.preparation-structure-view')).toContainText('No 3D model available')
  await expect(page.locator('.preparation-page .structure-viewer canvas')).toHaveCount(0)
  await page.getByRole('tab', { name: 'DNA sequence', exact: true }).click()
  await expect(page.getByRole('slider', { name: 'Sequence map position' })).toBeVisible()
})

test('does not present another candidate’s model plan as the selected protein’s plan', async ({ page }) => {
  await mockRun(page, 'C-07')
  await selectCandidate(page, 'C-05')
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
  await page.getByRole('navigation', { name: 'Preparation stages' }).getByRole('button', { name: /Experimental setup/ }).click()
  await expect(page.getByRole('heading', { name: 'Experimental setup', exact: true })).toBeVisible()
  await expect(page.getByText('Model-specific checkpoint', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Model equipment', { exact: true })).toHaveCount(0)
})

test('a live candidate without a protein sequence cannot export a substituted demo gene', async ({ page }) => {
  await mockRun(page)
  const run = makeRun()
  run.candidates[0].sequence = ''
  await page.route('**://127.0.0.1:8000/result/preparation-run', route => route.fulfill({ json: run }))
  await selectCandidate(page, 'C-05')
  await expect(page.locator('.preparation-sequence-empty')).toContainText('No valid sequence is available')
  await expect(page.getByRole('button', { name: 'Export DNA (.fasta)', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Copy sequence', exact: true })).toBeDisabled()
  expect(await displayedSequence(page)).toBe('')
})

for (const viewport of [{ width: 390, height: 844 }, { width: 1024, height: 768 }]) {
  test(`the complete preparation flow fits a ${viewport.width}px viewport`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/#setup/protein')
    await expect(page.getByRole('heading', { name: 'Review DNA sequence' })).toBeVisible()

    async function expectContained() {
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
      const body = page.locator('.route-content:not(.route-leaving) .lab-body')
      expect(await body.evaluate(element => element.scrollWidth - element.clientWidth), 'Page content fits without horizontal scrolling').toBeLessThanOrEqual(1)
      expect(await body.evaluate(element => getComputedStyle(element).scrollbarWidth), 'Scrolling remains available without a visible scrollbar').toBe('none')
      const footer = page.locator('.route-content:not(.route-leaving) .lab-footer')
      await expect(footer).toBeInViewport()
    }

    await expectContained()
    await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
    await expectContained()
    await page.getByRole('tab', { name: '3D model', exact: true }).click()
    await expectContained()
    await page.getByRole('tab', { name: 'Protein sequence', exact: true }).click()
    await expect(page.getByRole('tab', { name: 'Protein sequence', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.locator('.route-content:not(.route-leaving) .lab-body').evaluate(element => { element.scrollTop = element.scrollHeight })
    await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Set up your experiment' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Set up your experiment' })).toBeInViewport()
    await expectContained()
    await page.getByRole('radio', { name: /Fluorescence/ }).check()
    await page.getByRole('combobox', { name: 'Available reader', exact: true }).click()
    await expect(page.getByRole('listbox')).toBeInViewport({ ratio: 1 })
    await expectContained()
    await page.getByRole('option', { name: 'Plate reader', exact: true }).click()
    const summary = page.getByRole('complementary', { name: 'Experiment summary' })
    await expect(summary).toContainText('Fluorescence')
    await expect(summary).toContainText('Plate reader')
    await expectContained()
    await page.locator('.route-content:not(.route-leaving) .lab-body').evaluate(element => { element.scrollTop = element.scrollHeight })
    await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'From DNA to tested protein' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'From DNA to tested protein' })).toBeInViewport()
    await page.getByRole('navigation', { name: 'Preparation stages' }).getByRole('button', { name: /Test & compare/ }).click()
    await expect(page.getByRole('heading', { name: 'Test & compare', exact: true })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Stage details' })).toBeInViewport()
    await expectContained()
    await expect(page.getByRole('button', { name: 'Start test demo', exact: true })).toBeInViewport()
  })
}

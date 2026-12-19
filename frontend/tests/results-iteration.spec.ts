import { test, expect, type Page } from '@playwright/test'

type Reading = { value: string; unit: string; samples: number[]; note: string }
const setup = { objective: 'Compare target response', readout: 'Optical signal', equipment: 'Shared lab reader', sample: 'FIRST-SAMPLE', batch: 'B-001', ready: [true, true, true], samplesPerChannel: 5 }

function readings(target: number, unit = 'a.u.'): Record<number, Reading> {
  return Object.fromEntries([0.3, target, 0.5, 0.32].map((mean, index) => [index + 1, {
    value: mean.toFixed(2), unit, note: '', samples: [-0.02, -0.01, 0, 0.01, 0.02].map(offset => Number((mean + offset).toFixed(2))),
  }]))
}

function run(number: number, target: number, unit = 'a.u.', status: 'complete' | 'paused' = 'complete') {
  return { id: `trial-${number}`, number, round: 1, candidate: 'C-05', setup: { ...setup, sample: `SAMPLE-${number}` }, step: 5, complete: [0, 1, 2, 3, 4, 5], readings: readings(target, unit), status, created: '2026-11-15T10:00:00.000Z' }
}

async function seedTrials(page: Page, runs: ReturnType<typeof run>[]) {
  await page.goto('/')
  await page.evaluate(({ setup, runs }) => localStorage.setItem('biosensor-lab-v1:protein', JSON.stringify({
    rounds: [], setupCandidate: 'C-05', selectedResult: null, setup,
    run: runs.at(-1), previousRuns: runs.slice(0, -1), objective: 'Compare target response', designRounds: 1, draft: false, iteration: 'design',
  })), { setup, runs })
  await page.goto('/#history/protein')
}

const capture = (page: Page, name: string) => page.screenshot({ path: `/tmp/biosensor-results-qa-${name}.png`, animations: 'disabled' })

test.beforeEach(async ({ page }) => {
  await page.route('**://127.0.0.1:8000/**', route => route.abort())
  await page.route('**://localhost:8000/**', route => route.abort())
})

test('results show five samples per channel and one footer route to the complete study', async ({ page }) => {
  await page.goto('/#results/protein')
  await expect(page.getByRole('heading', { name: 'Results', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Analysis steps' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'What next?' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'View full record' })).toHaveCount(0)
  const chart = page.locator('.ladder')
  await expect(chart).toBeVisible()
  await expect(chart).toHaveAttribute('aria-label', /5 samples/)
  await expect(chart.locator('.ladder-sample-dot')).toHaveCount(20)
  await expect(chart).toContainText('±')
  await capture(page, 'results-desktop')
  await page.locator('.lab-footer').getByRole('button', { name: 'See full result', exact: true }).click()
  await expect(page).toHaveURL(/#history\/protein$/)
  await expect(page.getByRole('heading', { name: 'Trial comparison', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'New design round', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New trial', exact: true })).toBeVisible()
  await capture(page, 'iterate-desktop')
})

test('trial comparisons aggregate completed samples by unit and exclude paused runs', async ({ page }) => {
  await seedTrials(page, [run(1, 1.2), run(2, 2.2), run(3, 12, 'RFU'), run(4, 99, 'a.u.', 'paused')])
  const summary = page.getByRole('region', { name: 'Trial summary', exact: true })
  await expect(summary).toBeVisible()
  await expect(summary.locator('.trial-summary-totals > div').filter({ hasText: 'Completed trials' }).locator('dd')).toHaveText('3')
  await expect(summary.locator('.trial-summary-totals > div').filter({ hasText: 'Sample readings' }).locator('dd')).toHaveText('60')
  await expect(summary).toContainText('a.u.')
  await expect(summary).toContainText('RFU')
  await expect(summary.locator('.trial-pooled-group').filter({ hasText: 'Signal · a.u.' }).locator('.ch-target dd')).toContainText('1.70')
  await expect(summary.locator('.trial-pooled-group').filter({ hasText: 'Signal · RFU' }).locator('.ch-target dd')).toContainText('12.0')
  await expect(summary).toContainText('Paused')
  await expect(summary).not.toContainText('99.00')
  await capture(page, 'trial-comparison-desktop')
  await page.reload()
  await expect(summary).toContainText('1.70')
})

test('existing single-reading records keep their recorded sample counts', async ({ page }) => {
  const legacy = run(1, 1.2)
  await seedTrials(page, [legacy])
  await page.evaluate(() => {
    const key = 'biosensor-lab-v1:protein'
    const state = JSON.parse(localStorage.getItem(key) || '{}')
    delete state.run.setup.samplesPerChannel
    for (const reading of Object.values(state.run.readings) as Array<{ samples?: number[] }>) delete reading.samples
    localStorage.setItem(key, JSON.stringify(state))
  })
  await page.goto('/#results/protein')
  await expect(page.locator('.ladder')).toHaveAttribute('aria-label', /Target: mean 1.20 a.u., 1 sample;/)
  await expect(page.locator('.ladder-sample-dot')).toHaveCount(4)
  await page.getByRole('button', { name: 'See full result', exact: true }).click()
  await expect(page.locator('.trial-summary-totals > div').filter({ hasText: 'Sample readings' }).locator('dd')).toHaveText('4')
})

test('zero-valued sample sets remain visible in the results chart', async ({ page }) => {
  const zero = run(1, 0)
  zero.readings = Object.fromEntries([1, 2, 3, 4].map(step => [step, { value: '0', unit: 'a.u.', samples: [0, 0, 0, 0, 0], note: '' }]))
  await seedTrials(page, [zero])
  await page.goto('/#results/protein')
  await expect(page.locator('.ladder')).toHaveAttribute('aria-label', /Target: mean 0.00 a.u., 5 samples/)
  await expect(page.locator('.ladder-sample-dot')).toHaveCount(20)
  await expect(page.getByRole('heading', { name: 'No target response above the blank.', exact: true })).toBeVisible()
})

test('an unfinished archived trial can resume without losing the newer trial', async ({ page }) => {
  const earlier = { ...run(1, 1.2, 'a.u.', 'paused'), step: 2, complete: [0, 1] }
  const later = run(2, 2.2)
  await seedTrials(page, [earlier, later])
  await page.getByRole('region', { name: 'Unfinished trials', exact: true }).getByRole('button', { name: /Lab run 01/ }).click()
  await expect(page).toHaveURL(/#runner\/protein$/)
  await expect(page.getByRole('heading', { name: 'Record target response', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible()
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('biosensor-lab-v1:protein') || '{}'))
  expect(state.run).toEqual(earlier)
  expect(state.previousRuns).toEqual([later])
  await page.reload()
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect(page.getByLabel('Sample 1 signal', { exact: true })).toHaveValue('1.18')
  await expect(page.getByRole('button', { name: 'Save & next step', exact: true })).toBeEnabled()
})

test('a new branch carries selected parameters through a five-sample experiment and retains both trials', async ({ page }) => {
  const original = run(1, 1.2)
  await seedTrials(page, [original])
  await page.getByRole('button', { name: 'New trial', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New design round', exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Experiment objective', exact: true }).fill('Compare a fresh batch with the original.')
  await page.getByLabel('Sample ID', { exact: true }).fill('SECOND-SAMPLE')
  await page.getByLabel('Batch', { exact: true }).fill('B-002')
  await page.getByRole('combobox', { name: 'Samples per channel', exact: true }).click()
  await page.getByRole('option', { name: /^5 samples/ }).click()
  await capture(page, 'new-trial-desktop')
  await page.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(page).toHaveURL(/#runner\/protein$/)
  await expect(page.getByRole('heading', { name: 'Confirm your setup' })).toBeVisible()
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('biosensor-lab-v1:protein') || '{}'))
  expect((await stored()).previousRuns).toEqual([original])
  expect((await stored()).run).toMatchObject({ round: 2, number: 2, status: 'running', setup: { objective: 'Compare a fresh batch with the original.', sample: 'SECOND-SAMPLE', batch: 'B-002', samplesPerChannel: 5 } })
  expect((await stored()).rounds).toEqual([expect.objectContaining({ number: 2, parent: 1 })])
  await page.reload()
  await page.getByRole('button', { name: 'Save & next step', exact: true }).click()
  await expect(page.getByLabel('Sample 5 signal', { exact: true })).toBeVisible()
  await page.getByLabel('Sample 1 signal', { exact: true }).fill('0.3')
  await page.getByRole('button', { name: 'Save & next step', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('all 5 samples')
  for (const heading of ['Record baseline', 'Record target response', 'Record interferent response', 'Record control response']) {
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Use demo reading', exact: true }).click()
    await page.getByRole('button', { name: 'Save & next step', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Complete experiment', exact: true }).click()
  await expect(page).toHaveURL(/#results\/protein$/)
  expect((await stored()).run.status).toBe('complete')
  for (const step of [1, 2, 3, 4]) expect((await stored()).run.readings[step].samples).toHaveLength(5)
  await page.getByRole('button', { name: 'See full result', exact: true }).click()
  await expect(page.locator('.lab-tree')).toContainText('Round 2')
  await expect(page.getByRole('region', { name: 'Trial summary', exact: true })).toContainText('Lab run 01')
  await expect(page.getByRole('region', { name: 'Trial summary', exact: true })).toContainText('Lab run 02')
  await page.locator('.lab-tree').getByRole('button', { name: /Lab run 01/ }).click()
  await expect(page.locator('.lab-results-heading')).toContainText('SAMPLE-1')
})

test('results and trial forms fit a narrow viewport without document overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#results/protein')
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  await expect(page.locator('.ladder')).toBeVisible()
  await expect.poll(overflow).toBeLessThanOrEqual(1)
  await capture(page, 'results-mobile')
  await page.locator('.ladder').scrollIntoViewIfNeeded()
  await capture(page, 'results-chart-mobile')
  await page.getByRole('button', { name: 'See full result', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Trial comparison', exact: true })).toBeVisible()
  await expect.poll(overflow).toBeLessThanOrEqual(1)
  await capture(page, 'iterate-mobile')
  await page.getByRole('button', { name: 'New trial', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New design round', exact: true })).toBeVisible()
  await expect.poll(overflow).toBeLessThanOrEqual(1)
  await expect(page.getByRole('button', { name: 'Go', exact: true })).toBeVisible()
  await capture(page, 'new-trial-mobile')
  await page.getByRole('textbox', { name: 'Experiment objective', exact: true }).scrollIntoViewIfNeeded()
  await capture(page, 'new-trial-fields-mobile')
})

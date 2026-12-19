import { test, expect } from '@playwright/test'

const scores = [0, 15, 30, 59, 60, 64, 99, 100, null]
const scoredRun = {
  run_id: 'score-run', request: 'Low-confidence candidate scores', state: 'done', stage: null,
  stages: { design: { status: 'done', detail: 'BoltzGen completed' } }, use_fixtures: false,
  candidates: scores.map((score, index) => ({
    design_id: `C-${String(index + 1).padStart(2, '0')}`,
    sequence: 'QVQLVESGGGLVQAGGSLRLSCAAS', length: 24, modality: 'nanobody',
    target_iptm: score === null ? null : score / 100,
    interferents: [], selectivity_margin: 0, flags: [], structure: null,
  })),
}

test('an unavailable linked run never substitutes demo counts or candidates', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'unavailable-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => route.abort())
  await page.goto('/#generation/protein')
  await expect(page.getByRole('heading', { name: 'Run unavailable.', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Design branches', exact: true })).toHaveCount(0)
  await page.goto('/#candidates/protein')
  await expect(page.getByRole('heading', { name: 'No analysed candidates yet', exact: true })).toBeVisible()
  await expect(page.locator('.candidate-row')).toHaveCount(0)
  await page.goto('/#projects')
  await expect(page.locator('.project-row').filter({ hasText: 'Protein selectivity' })).toContainText('Waiting for run results')
})

test('confidence charts include low scores, both endpoints, and omit missing scores', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'score-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => new URL(route.request().url()).pathname === '/result/score-run'
    ? route.fulfill({ json: scoredRun }) : route.abort())
  await page.goto('/#candidates/protein')
  await page.getByRole('button', { name: 'Inspect C-02', exact: true }).click()
  const histogram = page.locator('.histogram')
  await expect(histogram).toHaveAttribute('aria-label', /distribution across 8 candidates, on a 0 to 100 scale.*C-02 scores 15.*Set average 53.4/)
  expect(await histogram.locator('.histogram-bar').evaluateAll(bars => bars.map(bar => Number((bar as HTMLElement).dataset.count))))
    .toEqual([1, 1, 0, 1, 0, 1, 2, 0, 0, 2])
  await expect(histogram.locator('.is-active')).toHaveAttribute('data-from', '10')
  await expect(page.getByText('C-02 is below the set average · 53.4', { exact: true })).toBeVisible()
  const gauge = page.getByRole('img', { name: 'C-02 iPTM: 15 of 100', exact: true })
  await expect(gauge.locator('span')).toHaveAttribute('style', 'width: 15%;')
  expect(await histogram.locator('[data-count="0"] i').evaluateAll(bars => bars.every(bar => bar.getBoundingClientRect().height === 0))).toBe(true)

  await page.getByRole('button', { name: 'Inspect C-08', exact: true }).click()
  await expect(histogram.locator('.is-active')).toHaveAttribute('data-from', '90')
  await expect(page.getByText('C-08 is above the set average · 53.4', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Inspect C-01', exact: true }).click()
  await expect(histogram.locator('.is-active')).toHaveAttribute('data-from', '0')
  await expect(page.locator('.stat-value')).toContainText('0')
  await page.getByRole('button', { name: 'Inspect C-09', exact: true }).click()
  await expect(histogram.locator('.is-active')).toHaveCount(0)
  await expect(page.locator('.stat-missing')).toContainText('Not available')
})

test('a completed generation updates the mounted candidate workspace without a reload', async ({ page }) => {
  let finished = false
  const completed = {
    ...scoredRun,
    job_spec: { n_designs: 50, n_candidates: 10 },
    candidates: [{ ...scoredRun.candidates[1], design_id: 'TNF-RETURNED' }],
  }
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'score-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/result/score-run' || pathname === '/status/score-run') return route.fulfill({ json: finished ? completed : {
      ...scoredRun, job_spec: { n_designs: 50, n_candidates: 10 }, state: 'running', stage: 'design', stages: { design: { status: 'running' } }, candidates: [],
    } })
    return route.abort()
  })
  await page.goto('/#generation/protein')
  await expect(page.getByRole('heading', { name: 'Designing your candidates.', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '0 of 10 analysed', exact: true })).toBeVisible()
  finished = true
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '1 of 10 analysed', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View candidates', exact: true }).click()
  await expect(page).toHaveURL(/#candidates\/protein$/)
  await expect(page.getByRole('button', { name: 'Inspect TNF-RETURNED', exact: true })).toBeVisible()
  await expect(page.locator('.stat-value')).toContainText('15')
  await expect(page.locator('.candidate-list .candidate-row')).toHaveCount(1)
})

for (const state of ['running', 'failed'] as const) {
  test(`a ${state} live run without results never substitutes demo candidates`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'empty-run' } })))
    await page.route('**://127.0.0.1:8000/**', route => {
      const path = new URL(route.request().url()).pathname
      if (path !== '/result/empty-run' && path !== '/status/empty-run') return route.abort()
      return route.fulfill({ json: {
        run_id: 'empty-run', request: 'Await actual design results', state,
        stage: state === 'running' ? 'design' : null,
        stages: { design: { status: state } },
        job_spec: { n_designs: 50, n_candidates: 10 }, use_fixtures: false,
        candidates: [], ...(state === 'failed' ? { error: 'Design job failed' } : {}),
      } })
    })
    await page.goto('/#candidates/protein')
    await expect(page.getByRole('heading', { name: 'No analysed candidates yet', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Inspect C-/ })).toHaveCount(0)
    await expect(page.locator('.candidate-list .candidate-row')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'View design progress', exact: true })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('graph hover and keyboard focus reveal candidate values without leaving the viewport', async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'score-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => new URL(route.request().url()).pathname === '/result/score-run'
    ? route.fulfill({ json: scoredRun }) : route.abort())
  await page.goto('/#candidates/protein')
  await page.getByRole('button', { name: 'Inspect C-02', exact: true }).click()
  const bucket = page.locator('.histogram-bar[data-from="10"]')
  const tooltip = page.getByRole('tooltip')
  await bucket.hover()
  await expect(tooltip).toBeVisible()
  await expect(tooltip.getByText('C-02 · viewing', { exact: true })).toBeVisible()
  await expect(tooltip.getByText('15 / 100', { exact: true })).toBeVisible()
  await expect(tooltip).toContainText(/1 candidate/)
  await page.screenshot({ path: testInfo.outputPath('histogram-hover.png'), fullPage: true })
  await page.mouse.move(1100, 80)
  await expect(tooltip).not.toBeVisible()
  await bucket.focus()
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText('C-02')

  await bucket.evaluate(element => (element as HTMLElement).blur())
  await page.locator('.histogram-bar[data-from="20"]').hover()
  await expect(tooltip).toContainText('No candidates scored in this range.')
  const sequence = page.locator('.property-bar').filter({ hasText: 'Sequence length' })
  await sequence.hover()
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText('24')
  await expect(tooltip).toContainText(/average/i)
  await page.mouse.move(1100, 80)
  await sequence.locator('.property-inspect').focus()
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText('24')
  await sequence.locator('.property-inspect').evaluate(element => (element as HTMLElement).blur())
  const unavailable = page.locator('.property-bar').filter({ hasText: 'Interface area' })
  await unavailable.hover()
  await expect(tooltip).toContainText(/unavailable|not available/i)

  await page.setViewportSize({ width: 960, height: 720 })
  await sequence.hover()
  await expect(tooltip).toBeVisible()
  const bounds = await tooltip.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(960)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(720)
})

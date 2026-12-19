import { test, expect, type Locator, type Page } from '@playwright/test'

// Expand only the scroll container for captures so evidence includes the ranking
// below the fold; responsive overflow checks still use the normal layout.
const captureStyle = '.app-shell { height: auto; min-height: 100dvh; } .workspace { height: auto; } .page-scroll { overflow: visible; flex: none; -webkit-mask-image: none; mask-image: none; }'


const sectionTitles = (page: Page) => page.locator('.generation-progress > ol > li .design-step-heading > h2')
const noLabPlan = (page: Page) => expect(page.getByRole('region', { name: 'Design generation', exact: true }).getByRole('heading', { name: 'Lab plan', exact: true })).toHaveCount(0)

const stageTimer = (page: Page, title: string) => page.locator('.generation-progress > ol > li')
  .filter({ has: page.getByRole('heading', { name: title, exact: true }) }).locator('time[datetime^="PT"]')

async function elapsedSeconds(timer: Locator) {
  const value = await timer.getAttribute('datetime')
  const duration = value?.match(/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/)
  expect(duration, 'Section timer exposes an ISO duration').not.toBeNull()
  return Number(duration?.[1] ?? 0) * 3600 + Number(duration?.[2] ?? 0) * 60 + Number(duration?.[3] ?? 0)
}

async function expectDuration(timer: Locator, seconds: number) {
  // Visible timers may round to whole seconds; never count queue time or time
  // after a stage has finished as time spent running that stage.
  await expect(timer).toBeVisible()
  await expect.poll(async () => Math.floor(await elapsedSeconds(timer))).toBe(Math.floor(seconds))
}

async function usePreview(page: Page, elapsed: number, paused = false) {
  await page.route('**://127.0.0.1:8000/**', route => route.abort())
  await page.route('**://localhost:8000/**', route => route.abort())
  await page.addInitScript(({ elapsed, paused }) => {
    const key = 'biosensor:generation:protein'
    if (localStorage.getItem(key)) return
    const started = Date.now() - elapsed
    localStorage.setItem(key, JSON.stringify({
      started, variant: 'success', ...(paused ? { stoppedAt: started + elapsed } : {}),
    }))
  }, { elapsed, paused })
}

test('all preview branches remain visible on desktop and mobile, including results needing review', async ({ page }, testInfo) => {
  const now = Date.now()
  await page.clock.setFixedTime(now)
  await usePreview(page, 15_000)
  await page.goto('/#generation/protein')
  const generation = page.getByRole('region', { name: 'Design generation', exact: true })
  const branches = page.getByRole('list', { name: 'Design branches', exact: true })
  const ranking = page.getByRole('region', { name: 'Ranked candidates', exact: true })
  await expect(generation).toBeVisible()
  await expect(page.locator('.design-session')).toContainText('50 of 50 generated · 10 of 10 analysed')
  await expect(branches.locator('[data-state="generated"]')).toHaveCount(40)
  await expect(branches.getByRole('listitem')).toHaveCount(50)
  await expect(branches.getByRole('listitem').filter({ hasText: 'C-06' })).toHaveAttribute('data-state', 'review')
  await expect(branches.getByRole('listitem').filter({ hasText: 'C-09' })).toHaveAttribute('data-state', 'review')
  await expect(ranking).toContainText('Sample ranking · pLDDT')
  await expect(ranking.getByRole('button')).toHaveCount(3)
  for (const id of ['C-07', 'C-10', 'C-05']) await expect(ranking).toContainText(id)
  await expect(ranking).not.toContainText('C-06')
  await expect(ranking).not.toContainText('C-09')
  const titles = ['Design brief', 'Generating candidates', 'Testing and ranking']
  const expected = [1.2, 3.7, 3.6]
  for (const [index, title] of titles.entries()) await expectDuration(stageTimer(page, title), expected[index])
  const completedTimes = await Promise.all(titles.map(title => stageTimer(page, title).getAttribute('datetime')))
  await page.clock.setFixedTime(now + 60_000)
  await page.reload()
  await expect(ranking).toBeVisible()
  expect(await Promise.all(titles.map(title => stageTimer(page, title).getAttribute('datetime')))).toEqual(completedTimes)

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 })
    await expect.poll(() => generation.evaluate(element => {
      const rect = element.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= window.innerWidth + 1
    })).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    await expect.poll(() => branches.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    for (const section of await page.locator('.generation-progress > ol > li').all()) {
      const title = await section.locator('.design-step-heading').boundingBox()
      const metadata = await section.locator('.design-step-meta').boundingBox()
      expect(metadata!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 1)
    }
    await expect(page.getByRole('button', { name: 'View candidates', exact: true })).toBeVisible()
    if (width === 1440) {
      await page.screenshot({ path: testInfo.outputPath(`generation-${width}.png`), fullPage: true, style: captureStyle })
    } else {
      await page.locator('.page-scroll').evaluate(element => { element.scrollTop = 0 })
      await page.screenshot({ path: testInfo.outputPath('generation-390-top.png') })
      await page.locator('.design-footer').scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath('generation-390-ranked.png') })
    }
  }
})

test('active preview branches show generated, working and queued designs distinctly', async ({ page }, testInfo) => {
  const now = Date.now()
  await page.clock.setFixedTime(now)
  await usePreview(page, 3500)
  await page.goto('/#generation/protein')
  const branches = page.getByRole('list', { name: 'Design branches', exact: true })
  await expect(branches.getByRole('listitem')).toHaveCount(50)
  await expect(branches.locator('[data-state="generated"]')).toHaveCount(20)
  await expect(branches.locator('[data-state="designing"]')).toHaveCount(10)
  await expect(branches.locator('[data-state="queued"]')).toHaveCount(20)
  await expect(page.getByRole('region', { name: 'Ranked candidates', exact: true })).toHaveCount(0)
  await expect(sectionTitles(page)).toHaveText(['Design brief', 'Generating candidates'])
  await noLabPlan(page)
  const briefTime = stageTimer(page, 'Design brief')
  const generationTime = stageTimer(page, 'Generating candidates')
  await expectDuration(briefTime, 1.2)
  await expectDuration(generationTime, 1.5)
  const finishedBrief = await briefTime.getAttribute('datetime')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 })
    await expect.poll(() => branches.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    if (width === 1440) {
      await page.screenshot({ path: testInfo.outputPath(`generation-active-${width}.png`), fullPage: true, style: captureStyle })
    } else {
      await page.locator('.page-scroll').evaluate(element => { element.scrollTop = 0 })
      await page.screenshot({ path: testInfo.outputPath('generation-active-390-top.png') })
      await page.locator('.design-footer').scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath('generation-active-390-bottom.png') })
    }
  }
  await page.clock.setFixedTime(now + 1000)
  await expectDuration(generationTime, 2.5)
  expect(await briefTime.getAttribute('datetime')).toBe(finishedBrief)
})

test('pausing preserves the individual branches after reload without showing a ranking', async ({ page }) => {
  const now = Date.now()
  await page.clock.setFixedTime(now)
  await usePreview(page, 3500, true)
  await page.goto('/#generation/protein')
  const branches = page.getByRole('list', { name: 'Design branches', exact: true })
  await expect(page.getByRole('heading', { name: 'Design paused.', exact: true })).toBeVisible()
  await expect(branches.getByRole('listitem')).toHaveCount(50)
  const snapshot = await branches.getByRole('listitem').evaluateAll(items => items.map(item => ({
    text: item.textContent, state: item.getAttribute('data-state'),
  })))
  expect(snapshot.some(item => item.state === 'generated')).toBe(true)
  expect(snapshot.some(item => item.state === 'designing' || item.state === 'checking')).toBe(false)
  await expect(page.getByRole('region', { name: 'Ranked candidates', exact: true })).toHaveCount(0)
  await expect(sectionTitles(page)).toHaveText(['Design brief', 'Generating candidates'])
  await noLabPlan(page)
  const pausedTime = stageTimer(page, 'Generating candidates')
  await expectDuration(pausedTime, 1.5)
  const pausedDuration = await pausedTime.getAttribute('datetime')
  await page.clock.setFixedTime(now + 60_000)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Design paused.', exact: true })).toBeVisible()
  expect(await pausedTime.getAttribute('datetime')).toBe(pausedDuration)
  expect(await branches.getByRole('listitem').evaluateAll(items => items.map(item => ({
    text: item.textContent, state: item.getAttribute('data-state'),
  })))).toEqual(snapshot)
  await expect(page.getByRole('button', { name: 'Replay preview', exact: true })).toBeVisible()
})

test('live branches await actual results and preserve backend ranking instead of eliminating flagged designs', async ({ page }) => {
  const now = Date.now()
  await page.clock.setFixedTime(now)
  const timestamp = (offset: number) => new Date(now + offset).toISOString()
  let finished = false
  let specReady = false
  let resultsReady = false
  const candidates = [
    { design_id: 'MARGIN-LEADER', target_iptm: .62, selectivity_margin: .48, flags: ['not_selective'] },
    { design_id: 'AFFINITY-LEADER', target_iptm: .96, selectivity_margin: .36, flags: [] },
    { design_id: 'THIRD-DESIGN', target_iptm: .74, selectivity_margin: .31, flags: [] },
    { design_id: 'FOURTH-DESIGN', target_iptm: .88, selectivity_margin: .12, flags: [] },
  ].map(candidate => ({
    ...candidate, sequence: 'QVQLVESGGGLVQAGGSLRLSCAAS', length: 24,
    modality: 'nanobody', interferents: [], structure: null,
  }))
  const common = {
    run_id: 'branch-run', request: 'Compare binder designs', use_fixtures: false,
    job_spec: { n_designs: 50, n_candidates: 10, target: { name: 'Tumour necrosis factor alpha' } },
  }
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'branch-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname !== '/result/branch-run' && pathname !== '/status/branch-run') return route.abort()
    if (!finished && !specReady) return route.fulfill({ json: {
      run_id: 'branch-run', request: common.request, use_fixtures: false,
      state: 'running', stage: 'spec', candidates: [], stages: {
        research: { status: 'done', started_at: timestamp(-9000), finished_at: timestamp(-5000) },
        spec: { status: 'running', started_at: timestamp(-4000), at: timestamp(-1000) },
      },
    } })
    return route.fulfill({ json: finished || resultsReady ? {
      ...common, state: finished ? 'done' : 'running', stage: finished ? null : 'plan', candidates,
      stages: {
        research: { status: 'done', started_at: timestamp(-9000), finished_at: timestamp(-5000) },
        spec: { status: 'done', started_at: timestamp(-4000), finished_at: timestamp(4000) },
        design: { status: 'done', started_at: timestamp(5000), finished_at: timestamp(35000) },
        score: { status: 'done', started_at: timestamp(35000), finished_at: timestamp(47000) },
        rank: { status: 'done', started_at: timestamp(47000), finished_at: timestamp(49000) },
        plan: { status: finished ? 'done' : 'running', started_at: timestamp(49000), ...(finished ? { finished_at: timestamp(59000) } : {}) },
      },
    } : {
      ...common, state: 'running', stage: 'score', candidates: [],
      stages: {
        research: { status: 'done', started_at: timestamp(-9000), finished_at: timestamp(-5000) },
        spec: { status: 'done', started_at: timestamp(-4000), finished_at: timestamp(4000) },
        design: { status: 'done', detail: '50 designs', started_at: timestamp(5000), finished_at: timestamp(35000) },
        score: { status: 'running', started_at: timestamp(35000), at: timestamp(39000) },
      },
    } })
  })
  await page.goto('/#generation/protein')
  await expect(page.getByRole('heading', { name: 'Designing your candidates.', exact: true })).toBeVisible()
  const branches = page.getByRole('list', { name: 'Design branches', exact: true })
  await expect(branches).toHaveCount(0)
  await expectDuration(stageTimer(page, 'Design brief'), 4)
  await page.clock.setFixedTime(now + 40_000)
  specReady = true
  await expect(branches.getByRole('listitem')).toHaveCount(50)
  await expect(branches).toContainText('Design 01')
  await expect(branches).toContainText('Awaiting results')
  await expect(branches.locator('[data-state="checked"], [data-state="review"]')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Ranked candidates', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'View candidates', exact: true })).toBeDisabled()
  await expectDuration(stageTimer(page, 'Generating candidates'), 30)
  await expectDuration(stageTimer(page, 'Testing candidates'), 5)

  await page.clock.setFixedTime(now + 55_000)
  resultsReady = true
  const ranking = page.getByRole('region', { name: 'Ranked candidates', exact: true })
  await expect(ranking).toContainText('Ranked by selectivity margin')
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
  await expect(ranking).toContainText('MARGIN-LEADER')
  await expect(ranking).toContainText('AFFINITY-LEADER')
  await expect(ranking).toContainText('THIRD-DESIGN')
  await expect(ranking).not.toContainText('FOURTH-DESIGN')
  const rankedText = await ranking.innerText()
  expect(rankedText.indexOf('MARGIN-LEADER')).toBeLessThan(rankedText.indexOf('AFFINITY-LEADER'))
  await expect(branches).toContainText('FOURTH-DESIGN')
  await expect(page.getByRole('button', { name: 'View candidates', exact: true })).toBeEnabled()
  await expectDuration(stageTimer(page, 'Testing candidates'), 12)
  await expectDuration(stageTimer(page, 'Ranking candidates'), 2)
  await noLabPlan(page)
  await page.clock.setFixedTime(now + 60_000)
  finished = true
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
  await noLabPlan(page)
  await page.clock.setFixedTime(now + 120_000)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
  await expectDuration(stageTimer(page, 'Generating candidates'), 30)
  await noLabPlan(page)
  await ranking.getByRole('button', { name: 'Inspect AFFINITY-LEADER', exact: true }).click()
  await expect(page).toHaveURL(/#candidates\/protein$/)
  await expect(page.getByRole('heading', { name: 'AFFINITY-LEADER', exact: true })).toBeVisible()
})

for (const scenario of [
  { name: 'full live run', generated: 50, analysed: 10, source: 'live', pool: 50, summary: '50 generated · 10 of 10 analysed' },
  { name: 'partial live run', generated: 47, analysed: 7, source: 'live', pool: 47, summary: '47 generated · 7 of 10 analysed' },
  { name: 'saved fixture', generated: null, analysed: 3, source: 'fixture', pool: 3, summary: 'Saved design results · 3 of 10 analysed' },
]) {
  test(`${scenario.name} keeps generated and analysed counts separate across views`, async ({ page }, testInfo) => {
    const run = {
      run_id: 'counts-run', request: 'Count verification', state: 'done', stage: null,
      use_fixtures: scenario.source !== 'live',
      job_spec: { n_designs: 50, n_candidates: 10 },
      design_counts: { requested: 50, analysis_requested: 10, generated: scenario.generated,
        shortlisted: scenario.analysed, analysed: scenario.analysed, source: scenario.source },
      stages: { design: { status: 'done' }, score: { status: 'done' }, rank: { status: 'done' } },
      candidates: Array.from({ length: scenario.analysed }, (_, index) => ({
        design_id: `ACTUAL-${index + 1}`, sequence: 'ACDEFGHIK', length: 9, modality: 'nanobody',
        target_iptm: .8, interferents: [], selectivity_margin: .4, flags: [],
      })),
    }
    await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'counts-run' } })))
    await page.route('**://127.0.0.1:8000/**', route => /\/(result|status)\/counts-run$/.test(new URL(route.request().url()).pathname)
      ? route.fulfill({ json: run }) : route.abort())
    await page.goto('/#generation/protein')
    await expect(page.locator('.design-session')).toHaveText(scenario.summary)
    const branches = page.getByRole('list', { name: 'Design branches', exact: true })
    await expect(branches.getByRole('listitem')).toHaveCount(scenario.pool)
    await expect(branches.locator('[data-state="checked"]')).toHaveCount(scenario.analysed)
    await expect(page.getByRole('heading', { name: `${scenario.analysed} of 10 analysed`, exact: true })).toBeVisible()
    if (scenario.name === 'full live run') await page.screenshot({ path: testInfo.outputPath('counts-generation.png'), fullPage: true, style: captureStyle })
    await page.getByRole('button', { name: 'View candidates', exact: true }).click()
    await expect(page.locator('.candidate-list-heading')).toContainText(scenario.summary)
    await expect(page.locator('.candidate-row')).toHaveCount(scenario.analysed)
    if (scenario.name === 'full live run') await page.screenshot({ path: testInfo.outputPath('counts-candidates.png') })
    await page.goto('/#projects')
    await expect(page.locator('.project-row').filter({ hasText: 'Protein selectivity' })).toContainText(scenario.summary)
  })
}


test('legacy polling keeps trees and observed section times through completion and reload', async ({ page }) => {
  const now = Date.now()
  const at = (offset: number) => new Date(now + offset).toISOString()
  await page.clock.setFixedTime(now)
  let phase = 0
  const spec = { n_designs: 6, n_candidates: 3, target: { name: 'Legacy target' } }
  const candidates = [1, 2, 3].map(index => ({
    design_id: `LEGACY-${index}`, target_iptm: .9 - index / 10,
    selectivity_margin: .6 - index / 10, flags: [], sequence: 'QVQLVESGGGLVQAGGSLRLSCAAS',
    length: 24, modality: 'nanobody', interferents: [], structure: null,
  }))
  const stages = () => phase === 0 ? {
    spec: { status: 'running', at: at(-4000) },
  } : phase === 1 ? {
    spec: { status: 'done', at: at(2000) }, design: { status: 'running', at: at(2000) },
  } : {
    spec: { status: 'done', at: at(2000) }, design: { status: 'done', at: at(12000) },
    score: { status: 'done', at: at(16000) }, rank: { status: 'done', at: at(16000) },
    plan: { status: phase === 3 ? 'done' : 'running', at: at(phase === 3 ? 30000 : 16000) },
  }
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'legacy-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => {
    const path = new URL(route.request().url()).pathname
    if (!['/status/legacy-run', '/result/legacy-run'].includes(path)) return route.abort()
    // Older /status never contains the spec/results and overwrites stage.at on completion.
    const snapshot = {
      run_id: 'legacy-run', state: phase === 3 ? 'done' : 'running',
      stage: phase === 0 ? 'spec' : phase === 1 ? 'design' : 'plan', stages: stages(),
    }
    return route.fulfill({ json: path.startsWith('/status') ? snapshot : {
      ...snapshot, request: 'Legacy request', job_spec: phase > 0 ? spec : null,
      use_fixtures: false, candidates: phase >= 2 ? candidates : [],
    } })
  })
  await page.goto('/#generation/protein')
  await expect(page.getByRole('heading', { name: 'Designing your candidates.', exact: true })).toBeVisible()
  await expectDuration(stageTimer(page, 'Design brief'), 4)

  phase = 1
  await page.clock.setFixedTime(now + 7000)
  const branches = page.getByRole('list', { name: 'Design branches', exact: true })
  await expect(branches.getByRole('listitem')).toHaveCount(6)
  await expectDuration(stageTimer(page, 'Design brief'), 6)
  await expectDuration(stageTimer(page, 'Generating candidates'), 5)

  phase = 2
  await page.clock.setFixedTime(now + 20000)
  await expect(page.getByRole('region', { name: 'Ranked candidates', exact: true })).toBeVisible()
  await expect(branches).toContainText('LEGACY-1')
  await expectDuration(stageTimer(page, 'Design brief'), 6)
  await expectDuration(stageTimer(page, 'Generating candidates'), 10)
  await noLabPlan(page)

  phase = 3
  await page.clock.setFixedTime(now + 35000)
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
  await expectDuration(stageTimer(page, 'Generating candidates'), 10)
  await noLabPlan(page)
  await page.clock.setFixedTime(now + 120000)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
  await expectDuration(stageTimer(page, 'Design brief'), 6)
  await expectDuration(stageTimer(page, 'Generating candidates'), 10)
  await noLabPlan(page)
  await expect(branches).toContainText('LEGACY-3')
})


test('preview reveals the next section only after its predecessor finishes', async ({ page }) => {
  const now = Date.now()
  await page.clock.setFixedTime(now)
  await usePreview(page, 0)
  await page.goto('/#generation/protein')
  await expect(sectionTitles(page)).toHaveText(['Design brief'])
  await expect(page.getByRole('list', { name: 'Design branches', exact: true })).toHaveCount(0)

  await page.clock.setFixedTime(now + 1300)
  await expect(sectionTitles(page)).toHaveText(['Design brief', 'Generating candidates'])
  await expectDuration(stageTimer(page, 'Design brief'), 1.2)
  await expect(page.getByRole('list', { name: 'Design branches', exact: true }).getByRole('listitem')).toHaveCount(50)

  await page.clock.setFixedTime(now + 5800)
  await expect(sectionTitles(page)).toHaveText(['Design brief', 'Generating candidates', 'Testing and ranking'])
  await expectDuration(stageTimer(page, 'Generating candidates'), 3.7)
  await expect(page.getByRole('region', { name: 'Ranked candidates', exact: true })).toHaveCount(0)

  await page.clock.setFixedTime(now + 10000)
  await expect(page.getByRole('region', { name: 'Ranked candidates', exact: true })).toBeVisible()
  await expect(sectionTitles(page)).toHaveText(['Design brief', 'Generating candidates', 'Testing and ranking'])
  await noLabPlan(page)
})

test('live sections reveal in order through warnings and skipped steps without a lab-plan section', async ({ page }) => {
  let phase = 0
  const ids = ['research', 'spec', 'design', 'score', 'rank', 'plan']
  const titles = ['Target research', 'Design brief', 'Generating candidates', 'Testing candidates', 'Ranking candidates']
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'reveal-run' } })))
  await page.route('**://127.0.0.1:8000/**', route => {
    if (!/\/(result|status)\/reveal-run$/.test(new URL(route.request().url()).pathname)) return route.abort()
    const stages = Object.fromEntries(ids.map((id, index) => [id, {
      status: phase < index ? 'pending' : phase === index ? 'running' : id === 'research' ? 'done_with_warnings' : id === 'spec' ? 'skipped' : 'done',
    }]))
    return route.fulfill({ json: {
      run_id: 'reveal-run', state: phase === 6 ? 'done' : 'running', stage: ids[phase] ?? null,
      stages, request: 'Sequential sections', candidates: [], use_fixtures: false,
      // Knowing the intended pool must not expose the design section before the brief finishes.
      job_spec: { n_designs: 4, n_candidates: 2 },
    } })
  })
  await page.goto('/#generation/protein')
  for (const index of [0, 1, 2, 3, 4, 5, 6]) {
    phase = index
    await expect(sectionTitles(page)).toHaveText(titles.slice(0, Math.min(index + 1, titles.length)))
    await noLabPlan(page)
    if (index >= 5) await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
    if (index < 2) await expect(page.getByRole('list', { name: 'Design branches', exact: true })).toHaveCount(0)
    else await expect(page.getByRole('list', { name: 'Design branches', exact: true }).getByRole('listitem')).toHaveCount(4)
  }
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
})

test('a failed live section retains completed work and hides later sections', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'failed-reveal' } })))
  await page.route('**://127.0.0.1:8000/**', route => {
    if (!/\/(result|status)\/failed-reveal$/.test(new URL(route.request().url()).pathname)) return route.abort()
    return route.fulfill({ json: {
      run_id: 'failed-reveal', request: 'Failure sections', state: 'failed', stage: 'design',
      error: 'Design generation stopped.', candidates: [], use_fixtures: false,
      job_spec: { n_designs: 4, n_candidates: 2 },
      stages: { research: { status: 'done' }, spec: { status: 'done' }, design: { status: 'failed' },
        score: { status: 'pending' }, rank: { status: 'pending' }, plan: { status: 'pending' } },
    } })
  })
  await page.goto('/#generation/protein')
  await expect(sectionTitles(page)).toHaveText(['Target research', 'Design brief', 'Generating candidates'])
  await expect(page.getByRole('alert')).toContainText('Design generation stopped.')
  await expect(page.getByRole('list', { name: 'Design branches', exact: true }).getByRole('listitem')).toHaveCount(4)
  await noLabPlan(page)
})


test('a later lab-plan failure does not replace the finished design result', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('biosensor-live-v1', JSON.stringify({ protein: { runId: 'plan-failed' } })))
  await page.route('**://127.0.0.1:8000/**', route => {
    if (!/\/(result|status)\/plan-failed$/.test(new URL(route.request().url()).pathname)) return route.abort()
    return route.fulfill({ json: {
      run_id: 'plan-failed', request: 'Finished design', state: 'failed', stage: 'plan',
      error: 'The lab plan failed.', candidates: [], use_fixtures: false,
      job_spec: { n_designs: 4, n_candidates: 2 },
      stages: { research: { status: 'done' }, spec: { status: 'done' }, design: { status: 'done' },
        score: { status: 'done' }, rank: { status: 'done' }, plan: { status: 'failed' } },
    } })
  })
  await page.goto('/#generation/protein')
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.', exact: true })).toBeVisible()
  await expect(sectionTitles(page)).toHaveText(['Target research', 'Design brief', 'Generating candidates', 'Testing candidates', 'Ranking candidates'])
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Start another run', exact: true })).toHaveCount(0)
  await noLabPlan(page)
})

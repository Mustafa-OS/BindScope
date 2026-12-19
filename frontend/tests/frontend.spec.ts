import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const rawFile = 'sample,signal,unit\nbaseline,0.31,a.u.\n'
const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const pageErrors: string[] = []
  errors.set(page, pageErrors)
  page.on('pageerror', error => pageErrors.push(error.message))
  // This suite describes the app with no backend, so block one however the
  // machine running the tests happens to be set up.
  await page.route('**://127.0.0.1:8000/**', route => route.abort())
  await page.route('**://localhost:8000/**', route => route.abort())
})
test.afterEach(async ({ page }) => {
  expect(errors.get(page), 'No unhandled browser errors').toEqual([])
})

async function prepareLab(page: Page, sample = 'TEST-SAMPLE') {
  await page.goto('/#candidates/protein')
  await page.getByRole('button', { name: 'Inspect C-05', exact: true }).click()
  await page.getByRole('button', { name: 'Select candidate', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Review DNA sequence' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue to setup', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Set up your experiment' })).toBeVisible()
  await page.getByLabel('Sample ID', { exact: true }).fill(sample)
  await page.getByRole('button', { name: 'View lab plan', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'From DNA to tested protein' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Preparation stages' }).getByRole('button', { name: /Test & compare/ }).click()
  await expect(page.getByRole('heading', { name: 'Test & compare', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Start test demo', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Confirm your setup' })).toBeVisible()
}

async function finishRun(page: Page) {
  await page.getByRole('button', { name: 'Save & next step' }).click()
  for (const heading of ['Record baseline', 'Record target response', 'Record interferent response', 'Record control response']) {
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Use demo reading' }).click()
    await page.getByRole('button', { name: 'Save & next step' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Review your measurements' })).toBeVisible()
  await page.getByRole('button', { name: 'Complete experiment' }).click()
  await expect(page.getByRole('heading', { name: 'Results', exact: true })).toBeVisible()
}

// Identify talks to the intake agent, so with no backend these tests assert the
// honest offline state and pick the journey up again at the design stage.
test('creates a project, restores its draft, and says plainly that intake is unreachable', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const brief = page.getByRole('textbox', { name: 'What do you want to detect?' })
  await expect(page.getByRole('button', { name: 'Begin your new discovery' })).toBeDisabled()
  await brief.fill('Detect caffeine in cold brew samples')
  await page.reload()
  await expect(brief).toHaveValue('Detect caffeine in cold brew samples')
  await page.getByRole('button', { name: 'Begin your new discovery' }).click()
  await expect(page.getByText('Identifying the molecule', { exact: true })).toBeVisible()
  // No target can be confirmed without the agent, so the stage will not advance.
  await expect(page.getByText('Still narrowing to one molecule.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Design binders' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Demo mode' })).toBeVisible()
  await page.getByRole('button', { name: 'All projects', exact: true }).click()
  await expect(page.getByRole('button', { name: /Detect caffeine in cold brew samples.*Resume/ })).toBeVisible()
})

test('migrates reserved project icons without losing projects and creates beyond five projects', async ({ page }) => {
  const legacyProjects = ['cube', 'surface', 'gyro', 'loop', 'ribbon'].map((asset, index) => ({
    id: `legacy-${index}`,
    name: `Saved study ${index + 1}`,
    brief: `Detect marker ${index + 1} in a stored sample`,
    description: `Original description ${index + 1}`,
    detail: `Original detail ${index + 1}`,
    asset,
    view: 'candidates',
    candidate: `C-${String(index + 1).padStart(2, '0')}`,
    sampleContext: `Sample context ${index + 1}`,
  }))
  const allowedAssets = ['helix', 'pocket', 'teardrop', 'gem', 'trio']
  const storedProjects = () => page.evaluate(() => JSON.parse(localStorage.getItem('biosensor-projects-v1') || '[]'))

  await page.goto('/')
  await page.evaluate(projects => localStorage.setItem('biosensor-projects-v1', JSON.stringify(projects)), legacyProjects)
  await page.reload()
  await expect(page.locator('.project-row')).toHaveCount(5)
  await expect.poll(async () => (await storedProjects()).every((project: { asset: string }) => allowedAssets.includes(project.asset))).toBe(true)
  const migrated = await storedProjects()
  expect(migrated).toEqual(legacyProjects.map(project => ({ ...project, asset: expect.any(String) })))
  await page.reload()
  await expect(page.locator('.project-row')).toHaveCount(5)
  expect(await storedProjects()).toEqual(migrated)

  // Five saved projects used to select an undefined default when the icon set shrank.
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const picker = page.getByRole('group', { name: 'Project icon', exact: true })
  await expect(picker.getByRole('radio')).toHaveCount(5)
  expect(await picker.getByRole('radio').evaluateAll(options => options.map(option => option.getAttribute('aria-label')))).toEqual(['Helix', 'Binding pocket', 'Droplet', 'Crystal', 'Molecule'])
  await expect(picker.locator('input:checked')).toHaveCount(1)
  await picker.getByTitle('Crystal', { exact: true }).click()
  await page.getByRole('textbox', { name: 'What do you want to detect?' }).fill('Detect a sixth marker')
  await page.getByRole('button', { name: 'Begin your new discovery' }).click()
  await expect(page).toHaveURL(/#identify\//)
  await expect.poll(async () => (await storedProjects()).length).toBe(6)
  const created = (await storedProjects())[5]
  expect(created).toMatchObject({ brief: 'Detect a sixth marker', asset: 'gem' })
  expect((await storedProjects()).slice(0, 5)).toEqual(migrated)

  await page.goto(`/#define/${created.id}/edit`)
  await expect(picker.getByRole('radio', { name: 'Crystal', exact: true })).toBeChecked()
  await picker.getByTitle('Molecule', { exact: true }).click()
  await page.getByRole('button', { name: 'Save & continue' }).click()
  await expect.poll(async () => (await storedProjects())[5].asset).toBe('trio')
  await page.reload()
  await page.goto(`/#define/${created.id}/edit`)
  await expect(picker.getByRole('radio', { name: 'Molecule', exact: true })).toBeChecked()
  expect((await storedProjects()).slice(0, 5)).toEqual(migrated)
})

test('the generation preview runs, cancels, replays and opens the candidate set', async ({ page }) => {
  await page.goto('/#generation/protein')
  await expect(page.getByRole('heading', { name: 'Your candidates are taking shape.' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel preview' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Design paused.' })).toBeVisible()
  await page.getByRole('button', { name: 'Replay preview' }).click()
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.' })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'View candidates', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Candidate explorer' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Inspect C-/ })).toHaveCount(10)
})

test('comparison adds a second model-and-evidence column in the current workspace', async ({ page }) => {
  await page.goto('/#candidates/protein')
  await page.getByRole('button', { name: 'Inspect C-05', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'C-05', exact: true })).toBeVisible()
  await expect(page.getByText('Tick two to compare')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Search candidates', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Filter candidates', { exact: true })).toHaveCount(0)
  await expect(page.locator('.candidate-list-footer')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /^Compare C-/ })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'C-05 evidence and statistics', exact: true })).toContainText('Structure confidence')

  const columns = page.locator('.candidate-viewer-column')
  await expect(columns).toHaveCount(1)
  const singleStage = await columns.first().locator('.candidate-stage').boundingBox()
  const singleStats = await columns.first().locator('.candidate-insights').boundingBox()
  expect(singleStage).not.toBeNull()
  expect(singleStats).not.toBeNull()
  expect(singleStats!.y).toBeGreaterThanOrEqual(singleStage!.y + singleStage!.height - 1)

  await page.getByRole('button', { name: 'Compare against', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Compare with C-05', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Compare with C-07', exact: true }).click()

  // Comparison is another column of the same workspace, with no route change.
  await expect(page).toHaveURL(/#candidates\/protein$/)
  await expect(page.locator('.candidate-sidebar')).toHaveClass(/is-collapsed/)
  await expect(page.getByRole('checkbox', { name: /^Compare C-/ })).toHaveCount(0)
  await expect(columns).toHaveCount(2)
  for (const id of ['C-05', 'C-07']) {
    const column = page.locator(`.candidate-viewer-column[data-candidate-id="${id}"]`)
    await expect(column.getByRole('heading', { name: id, exact: true })).toBeVisible()
    await expect(column.getByRole('region', { name: `${id} evidence and statistics`, exact: true })).toContainText('Structure confidence')
    const stage = await column.locator('.candidate-stage').boundingBox()
    const stats = await column.locator('.candidate-insights').boundingBox()
    expect(stats!.y).toBeGreaterThanOrEqual(stage!.y + stage!.height - 1)
  }
  const [left, right] = await Promise.all([columns.nth(0).boundingBox(), columns.nth(1).boundingBox()])
  expect(right!.x).toBeGreaterThanOrEqual(left!.x + left!.width)
  expect(Math.abs(left!.y - right!.y)).toBeLessThanOrEqual(1)

  // Each full panel scrolls independently, so neither one's lower evidence is lost.
  await columns.first().evaluate(element => { element.scrollTop = element.scrollHeight })
  expect(await columns.first().evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  expect(await columns.nth(1).evaluate(element => element.scrollTop)).toBe(0)
  await expect(columns.first().locator('.candidate-disclaimer')).toBeInViewport()
  await page.getByRole('button', { name: 'Focus C-05', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Focus C-05', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(columns).toHaveCount(2)
  await expect(page).toHaveURL(/#candidates\/protein$/)

  // Dropping back to one candidate restores the list and keeps the remaining selection.
  await columns.filter({ has: page.getByRole('heading', { name: 'C-07', exact: true }) }).locator('.stage-title').hover()
  await page.getByRole('button', { name: 'Remove C-07 from the comparison' }).click()
  await expect(page).toHaveURL(/#candidates\/protein$/)
  await expect(columns).toHaveCount(1)
  await expect(page.getByRole('button', { name: /^Inspect C-/ })).toHaveCount(10)
  await expect(page.getByRole('checkbox', { name: /^Compare C-/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'C-05', exact: true })).toBeVisible()

  // All candidates remain reachable, including one without a returned score.
  await page.getByRole('button', { name: 'Inspect C-06', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: /^Inspect C-/ })).toHaveCount(10)
  await expect(page.getByRole('region', { name: 'C-06 evidence and statistics', exact: true })).toContainText('Not available')

})

test('comparison picker excludes the current candidate and closes with Escape or an outside click', async ({ page }, testInfo) => {
  await page.goto('/#candidates/protein')
  await page.getByRole('button', { name: 'Inspect C-05', exact: true }).click()
  const trigger = page.getByRole('button', { name: 'Compare against', exact: true })
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await trigger.click()
  const menu = page.getByRole('menu', { name: 'Compare C-05 against', exact: true })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem')).toHaveCount(9)
  await page.screenshot({ path: testInfo.outputPath('comparison-picker.png'), fullPage: true })
  await expect(menu.getByRole('menuitem', { name: 'Compare with C-05', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu).not.toBeVisible()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(menu).toBeVisible()
  await page.getByRole('heading', { name: 'C-05', exact: true }).click()
  await expect(menu).not.toBeVisible()
  await expect(page.locator('.candidate-viewer-column')).toHaveCount(1)

  await trigger.click()
  await menu.getByRole('menuitem', { name: 'Compare with C-07', exact: true }).click()
  const title = page.locator('[data-candidate-id="C-05"] .stage-title')
  const remove = title.getByRole('button', { name: 'Remove C-05 from the comparison', exact: true })
  await page.mouse.move(1100, 80)
  await expect(remove).toHaveCSS('opacity', '0')
  await title.hover()
  await expect(remove).toHaveCSS('opacity', '1')
  await remove.click()
  await expect(page.locator('.candidate-viewer-column')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'C-07', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Compare against', exact: true })).toBeVisible()
})

test('saves a complete lab run with pause/resume, attachment recovery, and exported readings', async ({ page }) => {
  await prepareLab(page)
  await page.getByRole('navigation', { name: 'Experiment steps' }).getByRole('button', { name: 'Controls' }).click()
  await expect(page.getByRole('alert')).toHaveText('Complete the current step before moving ahead.')
  await page.getByRole('button', { name: 'Save & next step' }).click()
  await expect(page.getByRole('heading', { name: 'Record baseline', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Save & next step' }).click()
  await expect(page.getByRole('alert')).toHaveText('Enter a numerical signal for all 5 samples before continuing.')
  await page.getByRole('button', { name: 'Use demo reading' }).click()
  await page.getByRole('textbox', { name: 'Observations (optional)', exact: true }).fill('Baseline captured for the fixture sample.')
  await page.getByLabel('Upload raw data', { exact: true }).setInputFiles({ name: 'baseline.csv', mimeType: 'text/csv', buffer: Buffer.from(rawFile) })
  await expect(page.getByText('baseline.csv', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.getByLabel('Sample 1 signal', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save & next step' })).toBeDisabled()
  await page.reload()
  await expect(page.getByText('Experiment paused. Your progress is saved on this device.')).toBeVisible()
  await expect(page.getByLabel('Mean signal', { exact: true })).toHaveValue('0.31')
  await expect(page.getByRole('textbox', { name: 'Observations (optional)', exact: true })).toHaveValue('Baseline captured for the fixture sample.')
  await expect(page.getByText('baseline.csv', { exact: true })).toBeVisible()
  const rawDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download file', exact: true }).click()
  const rawDownload = await rawDownloadPromise
  expect(await readFile((await rawDownload.path())!, 'utf8')).toBe(rawFile)
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await page.getByRole('button', { name: 'Save & next step' }).click()
  await expect(page.getByRole('heading', { name: 'Record target response', exact: true })).toBeVisible()
  await expect(page.getByText('Comparisons appear here as soon as two channels are recorded.')).toBeVisible()
  await page.getByRole('button', { name: 'Use demo reading' }).click()
  await expect(page.getByLabel('Live strip').getByText('Target is 4.0× the blank')).toBeVisible()
  await page.getByRole('button', { name: 'Start timer' }).click()
  await expect(page.getByRole('button', { name: 'Pause timer' })).toBeVisible()
  await page.getByRole('button', { name: 'Save & next step' }).click()
  for (const heading of ['Record interferent response', 'Record control response']) {
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Use demo reading' }).click()
    await page.getByRole('button', { name: 'Save & next step' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Review your measurements' })).toBeVisible()
  await page.getByRole('button', { name: 'Complete experiment' }).click()
  await expect(page.locator('.ladder')).toHaveAttribute('aria-label', /Target: mean 1.24 a.u., 5 samples.*Blank: mean 0.31 a.u., 5 samples/)
  await expect(page.locator('.ladder-sample-dot')).toHaveCount(20)
  await expect(page.getByRole('heading', { name: 'Target response is 4.2× the interferent response.' })).toBeVisible()
  await expect(page.locator('.lab-metrics')).toContainText('Signal to blank4.0×')
  await expect(page.locator('.lab-metrics')).toContainText('Non-specific signal+0.01 a.u.')
  await expect(page.getByRole('list', { name: 'Data checks' }).getByRole('listitem')).toHaveText(['Units matched', 'Controls recorded', '1 raw file linked'])
  const exportPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export report' }).click()
  const report = await exportPromise
  expect(report.suggestedFilename()).toBe('biosensor-TEST-SAMPLE-report.csv')
  const csv = await readFile((await report.path())!, 'utf8')
  expect(csv).toContain('"Candidate","C-05","Sample","TEST-SAMPLE"')
  expect(csv).toContain('"Record baseline","0.31","a.u.","Baseline captured for the fixture sample.","baseline.csv"')
  expect(csv).toContain('"Target response","1.24","a.u."')
  expect(csv).toContain('"Individual samples","Sample","Signal","Unit"')
  expect(csv.split('\n').filter(row => /^"(Blank|Target|Interferent|Control)","[1-5]",/.test(row))).toHaveLength(20)
  await page.reload()
  await expect(page.getByText('Simulated lab data', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Raw data', exact: true }).click()
  await expect(page.getByRole('button', { name: 'baseline.csv', exact: true })).toBeVisible()
})

test('a new trial retains the original record and starts a fresh sample', async ({ page }) => {
  await prepareLab(page, 'ORIGINAL-SAMPLE')
  await finishRun(page)
  await page.getByRole('button', { name: 'See full result', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Trial comparison', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'New trial', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New design round', exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Experiment objective', exact: true }).fill('Repeat with a new sample.')
  await page.getByLabel('Sample ID', { exact: true }).fill('REPEAT-SAMPLE')
  await page.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Confirm your setup', exact: true })).toBeVisible()
  await expect(page.locator('.lab-definition')).toContainText('REPEAT-SAMPLE')
  await page.evaluate(() => { window.location.hash = window.location.hash.replace(/^#[^/]+/, '#history') })
  await page.locator('.lab-tree').getByRole('button', { name: /Lab run 01.*ORIGINAL-SAMPLE.*Complete/ }).click()
  await expect(page.locator('.lab-results-heading')).toContainText('C-05 · ORIGINAL-SAMPLE · Protocol v1')
  await expect(page.getByText('Simulated lab data', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.locator('.lab-results-heading')).toContainText('C-05 · ORIGINAL-SAMPLE · Protocol v1')
})

test('a new design round saves its submitted parameters separately from later drafts', async ({ page }) => {
  await page.goto('/#history/water')
  await page.getByRole('button', { name: 'New trial', exact: true }).click()
  const objective = 'Reduce interferent response while preserving the target response.'
  await page.getByRole('textbox', { name: 'Experiment objective', exact: true }).fill(objective)
  await page.getByRole('combobox', { name: 'Samples per channel', exact: true }).click()
  await page.getByRole('option', { name: /^3 samples/ }).click()
  await page.getByRole('combobox', { name: 'Readout', exact: true }).click()
  await page.getByRole('option', { name: /^Fluorescence intensity/ }).click()
  await page.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(page).toHaveURL(/#runner\/water$/)
  await expect(page.getByRole('heading', { name: 'Confirm your setup', exact: true })).toBeVisible()
  const savedRound = () => page.evaluate(() => JSON.parse(localStorage.getItem('biosensor-lab-v1:water') || '{}').rounds[0])
  expect(await savedRound()).toMatchObject({ number: 2, parent: 1, objective })
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('biosensor-lab-v1:water') || '{}').run.setup)).toMatchObject({ objective, readout: 'Fluorescence intensity', samplesPerChannel: 3 })
  await page.goto('/#history/water')
  await expect(page.locator('.lab-tree')).toContainText('Round 2')
  await page.getByRole('button', { name: 'New trial', exact: true }).click()
  await page.getByRole('textbox', { name: 'Experiment objective', exact: true }).fill('A different objective for a later round.')
  await page.reload()
  expect(await savedRound()).toMatchObject({ number: 2, parent: 1, objective })
})

test('workflow steps animate through their states, replay, preserve failed checks and retry', async ({ page }) => {
  await page.goto('/#generation/protein')
  const steps0 = page.locator('.route-content:not(.route-leaving) .generation-progress > ol > li')
  await expect(steps0.first().getByRole('img', { name: 'Done' })).toBeVisible({ timeout: 15_000 })

  // Replaying puts every step back to the start, then forward again.
  await page.evaluate(() => window.dispatchEvent(new Event('demo:replay')))
  await expect(steps0).toHaveCount(1)
  await expect(steps0.first().getByRole('heading', { name: 'Design brief', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Testing and ranking', exact: true })).toHaveCount(0)
  await expect(steps0).toHaveCount(3, { timeout: 25_000 })
  await expect(steps0.last().getByRole('img', { name: 'Done' })).toBeVisible({ timeout: 25_000 })

  // A failed step states what happened, keeps earlier steps, and recovers on retry.
  // Restore a run at its failure event without depending on debug header controls.
  await page.evaluate(() => localStorage.setItem('biosensor:generation:protein', JSON.stringify({ started: Date.now() - 7700, variant: 'failure' })))
  await page.reload()
  const steps = steps0
  await expect(steps.nth(2)).toHaveAttribute('data-status', 'failed', { timeout: 20_000 })
  await expect(steps.nth(1)).toHaveAttribute('data-status', 'completed')
  const failure = page.getByRole('alert')
  await expect(failure).toContainText('Generated candidates are kept.')
  const branches = page.getByRole('list', { name: 'Design branches', exact: true })
  await expect(branches.locator('[data-state="checked"], [data-state="review"]')).toHaveCount(6)
  await expect(branches.locator('[data-state="generated"]')).toHaveCount(44)
  await expect(page.getByRole('region', { name: 'Ranked candidates', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry step' }).click()
  await expect(steps.nth(2)).toHaveAttribute('data-status', 'completed', { timeout: 20_000 })
  await expect(page.getByRole('heading', { name: 'Your candidates are ready.' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)

  // The preparation example is available immediately, independently of design preview failures.
  await page.goto('/#protocol/protein')
  await expect(page.getByRole('heading', { name: 'From DNA to tested protein' })).toBeVisible()
  const preparation = page.getByRole('navigation', { name: 'Preparation stages' })
  await preparation.getByRole('button', { name: /Harvest & purify/ }).click()
  await expect(page.getByRole('heading', { name: 'Harvest & purify', exact: true })).toBeVisible()

  // Reset clears the workspace and returns to Projects.
  await page.evaluate(async () => {
    const modulePath = '/src/demo/settings.ts'
    const { resetDemo } = await import(modulePath)
    resetDemo()
  })
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible()
  // Only the restored fixture projects remain; every run, draft and preview is gone.
  await expect(page.locator('.project-row')).toHaveCount(3)
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('biosensor') && key !== 'biosensor-projects-v1'))).toEqual([])
})

test('the action bar stays docked at the foot of the workspace without covering content', async ({ page }) => {
  for (const view of ['setup', 'protocol', 'results', 'history']) {
    await page.goto(`/#${view}/protein`)
    // Only the arriving stage counts; the departing one is still in the DOM mid-transition.
    const live = page.locator('.route-content:not(.route-leaving)')
    const footer = live.locator('.lab-footer')
    await expect(footer).toBeVisible()
    const [bar, workspace, body] = await Promise.all([
      footer.boundingBox(),
      page.locator('.workspace').boundingBox(),
      live.locator('.lab-body').boundingBox(),
    ])
    if (!bar || !workspace || !body) throw new Error(`${view} is missing its layout`)
    expect(Math.abs((bar.y + bar.height) - (workspace.y + workspace.height)), `${view} bar sits at the foot of the workspace`).toBeLessThanOrEqual(2)
    expect(body.y + body.height, `${view} content ends above the bar`).toBeLessThanOrEqual(bar.y + 1)
    expect(await live.locator('.lab-page').evaluate(element => element.scrollHeight - element.clientHeight), `${view} page does not scroll behind the bar`).toBeLessThanOrEqual(1)
  }


})

test('small desktop layouts keep the document within the viewport across the main flows', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 720 })
  for (const view of ['projects', 'define', 'identify', 'generation', 'candidates', 'compare', 'setup', 'protocol', 'results', 'history']) {
    await page.goto(`/#${view}/protein`)
    await expect(page.locator('.route-content:not(.route-leaving)')).toBeVisible()
    expect(await page.locator('.route-leaving').evaluateAll(elements => elements.every(element => element.hasAttribute('inert') && element.getAttribute('aria-hidden') === 'true')), 'Outgoing stages are excluded from focus and accessibility').toBe(true)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), { message: `${view} should not create horizontal document overflow` }).toBeLessThanOrEqual(1)
    expect(await page.locator('.workspace').evaluate(element => element.scrollWidth - element.clientWidth), `${view} workspace overflow`).toBeLessThanOrEqual(1)
  }
})

test.describe('project search', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('keyboard search matches names and descriptions, preserves queries, and clears cleanly', async ({ page }) => {
    await page.goto('/')
    const trigger = page.getByRole('button', { name: 'Open project search', exact: true })
    const search = page.getByRole('textbox', { name: 'Search projects', exact: true })
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Control+k')
    await expect(search).toBeFocused()
    await search.fill('  MEASUREMENTS  ')
    await expect(page.locator('.project-row')).toHaveCount(1)
    await expect(page.locator('.project-row')).toContainText('Water sample study')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#results\/water$/)

    await page.keyboard.press('Meta+k')
    await expect(search).toBeFocused()
    await search.fill('  recognition  ')
    const match = page.locator('.search-results').getByRole('button', { name: 'Protein selectivity', exact: true })
    await expect(match).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await expect(match).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#candidates\/protein$/)

    await page.keyboard.press('Control+k')
    await expect(search).toBeFocused()
    await search.fill('missing-project')
    await expect(page.getByRole('status').filter({ hasText: 'No matching projects' })).toBeVisible()
    await page.getByRole('heading', { name: 'C-07', exact: true }).click()
    await expect(search).toHaveValue('missing-project')
    await expect(search).toBeVisible()
    await page.getByRole('button', { name: 'Clear search', exact: true }).click()
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
    await page.getByRole('heading', { name: 'C-07', exact: true }).click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')

    await page.keyboard.press('Meta+k')
    await expect(search).toBeFocused()
    await search.fill('coffee')
    await expect(page.locator('.search-results').getByRole('button', { name: 'Coffee detection', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(trigger).toBeFocused()
    await expect(search).toHaveCount(0)
  })

  test('pointer proximity reveals search without taking focus from an unfinished brief', async ({ page }) => {
    await page.goto('/#define/protein')
    const brief = page.getByRole('textbox', { name: 'What do you want to detect?' })
    const trigger = page.getByRole('button', { name: 'Open project search', exact: true })
    await brief.fill('Keep editing this sensing brief')
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    const bounds = await trigger.boundingBox()
    if (!bounds) throw new Error('Search trigger has no clickable bounds')
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height + 12)
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('textbox', { name: 'Search projects', exact: true })).toBeVisible()
    await expect(brief).toBeFocused()
    await page.mouse.move(15, 900)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(brief).toBeFocused()
    await expect(brief).toHaveValue('Keep editing this sensing brief')
  })

  test.describe('on a small touch viewport', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

    test('opens by tap, keeps search usable, and fits the viewport', async ({ page }) => {
      await page.goto('/')
      await page.getByRole('button', { name: 'Open project search', exact: true }).tap()
      const search = page.getByRole('textbox', { name: 'Search projects', exact: true })
      await expect(search).toBeFocused()
      await search.fill('coffee')
      await expect(page.locator('.project-row')).toHaveCount(1)
      const inputBounds = await search.boundingBox()
      expect(inputBounds).not.toBeNull()
      expect(inputBounds!.x).toBeGreaterThanOrEqual(0)
      expect(inputBounds!.x + inputBounds!.width).toBeLessThanOrEqual(390)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
      await page.locator('.project-row').tap()
      await expect(page).toHaveURL(/#identify\/coffee$/)
      await page.getByRole('button', { name: 'Open project search', exact: true }).tap()
      await expect(search).toBeFocused()
      await search.fill('measurements')
      await page.locator('.search-results').getByRole('button', { name: 'Water sample study', exact: true }).tap()
      await expect(page).toHaveURL(/#results\/water$/)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    })
  })
})

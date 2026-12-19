import { test, expect, type Page } from '@playwright/test'

const designTrigger = 'Open project timeline, Design, stage 3 of 7'
const designStage = 'Stage 3: Design, current stage'
const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const pageErrors: string[] = []
  errors.set(page, pageErrors)
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.route('**://127.0.0.1:8000/**', route => route.abort())
  await page.route('**://localhost:8000/**', route => route.abort())
})

test.afterEach(async ({ page }) => {
  expect(errors.get(page), 'No unhandled browser errors').toEqual([])
})

test.describe('the animated project timeline', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('emphasises the current stage and dismisses from Escape, outside, whitespace or the current stage', async ({ page }) => {
    await page.goto('/#generation/protein')
    const trigger = page.getByRole('button', { name: designTrigger, exact: true })
    const dialog = page.locator('#project-timeline')
    const dismiss = [
      () => page.keyboard.press('Escape'),
      () => page.mouse.click(20, 700),
      () => page.locator('.stage-timeline-panel').click({ position: { x: 4, y: 4 } }),
      () => dialog.getByRole('button', { name: designStage, exact: true }).click(),
    ]

    for (const [index, close] of dismiss.entries()) {
      await trigger.click()
      await expect(dialog).toBeVisible()
      const active = dialog.getByRole('button', { name: designStage, exact: true })
      await expect(active).toBeFocused()
      await expect(dialog.getByRole('button', { name: /^Stage \d:/ })).toHaveCount(7)

      if (index === 0) {
        const sizes = await dialog.locator('.stage-timeline-step').evaluateAll(steps => steps.map(step => ({
          current: step.getAttribute('aria-current') === 'step',
          icon: step.querySelector('.stage-timeline-art .design-asset')!.getBoundingClientRect().width,
          label: parseFloat(getComputedStyle(step.querySelector('.stage-timeline-label')!).fontSize),
          dot: step.querySelector('.stage-timeline-marker')!.getBoundingClientRect().width,
          markerText: step.querySelector('.stage-timeline-marker')!.textContent?.trim(),
        })))
        const current = sizes.find(stage => stage.current)!
        for (const other of sizes.filter(stage => !stage.current)) {
          expect(current.icon, 'Current icon is the largest').toBeGreaterThan(other.icon)
          expect(current.label, 'Current name is the largest').toBeGreaterThan(other.label)
          expect(current.dot, 'Current progress dot is the widest').toBeGreaterThan(other.dot)
        }
        expect(sizes.every(stage => !stage.markerText), 'Progress uses dots without numbered badges').toBe(true)
      }

      await close()
      await expect(dialog).toHaveAttribute('inert', '')
      await expect(dialog).toHaveCount(0)
      await expect(trigger).toHaveAttribute('aria-expanded', 'false')
      await expect(trigger).toBeFocused()
      await expect(page).toHaveURL(/#generation\/protein$/)
    }
  })

  test('finishes the closing cascade before navigating to the selected stage', async ({ page }) => {
    await page.goto('/#generation/protein')
    await page.getByRole('button', { name: designTrigger, exact: true }).click()
    const dialog = page.locator('#project-timeline')
    await dialog.getByRole('button', { name: 'Stage 6: Results', exact: true }).click()

    await expect(dialog).toHaveAttribute('inert', '')
    expect(page.url(), 'Navigation waits until the closing animation completes').toMatch(/#generation\/protein$/)
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(/#results\/protein$/)
    const resultTrigger = page.getByRole('button', { name: 'Open project timeline, Results, stage 6 of 7', exact: true })
    await expect(resultTrigger).toBeFocused()
    await resultTrigger.click()
    await expect(dialog.getByRole('button', { name: 'Stage 6: Results, current stage', exact: true })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })
})

test.describe('the timeline on a small screen with reduced motion', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  test('keeps new-project stages locked, fits the viewport and allows navigation in saved projects', async ({ page }) => {
    await page.goto('/#define/protein')
    await page.getByRole('button', { name: 'Open project timeline, Define, stage 1 of 7', exact: true }).click()
    const dialog = page.locator('#project-timeline')
    const stages = dialog.getByRole('button', { name: /^Stage \d:/ })
    await expect(stages).toHaveCount(7)
    await expect(dialog.getByRole('button', { name: 'Stage 1: Define, current stage', exact: true })).toBeEnabled()
    await expect(dialog.locator('button:disabled')).toHaveCount(6)
    const last = await stages.last().boundingBox()
    expect(last).not.toBeNull()
    expect(last!.y + last!.height).toBeLessThanOrEqual(844)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    await page.goto('/#generation/protein')
    await page.getByRole('button', { name: designTrigger, exact: true }).click()
    await expect(dialog.locator('button:disabled')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Stage 7: Iterate', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(/#history\/protein$/)
    await expect(page.getByRole('button', { name: 'Open project timeline, Iterate, stage 7 of 7', exact: true })).toBeFocused()
  })
})

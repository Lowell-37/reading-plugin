import { test, expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { launchExtension } from './helpers/extension-launch'

const bookPath = resolve('tests/fixtures/books/boundaries.epub')

for (const edition of [
  { name: 'root', path: resolve('.') },
  { name: '@wxt WXT', path: resolve('.output/chrome-mv3') },
]) {
  test(`${edition.name}: continuous mode crosses short, blank, image and long chapter boundaries smoothly`, async () => {
    await assertContinuousBoundaries(edition.path)
  })
}

async function assertContinuousBoundaries(extensionPath: string) {
  const { context, page, pageErrors } = await launchExtension(extensionPath)
  try {
    await page.locator('#file-input').setInputFiles(bookPath)
    await expect(page.locator('#toc button')).toHaveCount(14)
    await expect(page.locator('#loading-view')).toBeHidden({ timeout: 30_000 })
    await page.locator('#settings-button').click()
    await page.locator('[data-flow="scrolled"]').click()
    await page.locator('#close-settings').click()
    await expect(page.locator('.continuous-ebook')).toBeVisible()
    await expect(page.locator('.continuous-section')).toHaveCount(14)
    await expect.poll(() => loadedFrameCount(page)).toBeGreaterThan(1)

    const chapters = page.locator('.continuous-section')
    await expect(chapters.nth(0).frameLocator('iframe').getByText('SHORT-CHAPTER-START', { exact: true })).toBeInViewport()
    const imageChapter = chapters.nth(2).frameLocator('iframe')
    await expect(imageChapter.getByText('IMAGE-CHAPTER', { exact: true })).toBeInViewport()
    await expect.poll(() => imageChapter.getByAltText('Boundary illustration').evaluate(
      (image: HTMLImageElement) => image.naturalWidth,
    )).toBeGreaterThan(0)

    const imageHeight = await sectionHeight(page, 2)
    expect(imageHeight).toBeGreaterThan(400)

    const blankBottom = await sectionBottom(page, 1)
    await page.locator('.continuous-ebook').hover()
    await page.mouse.wheel(0, 900)
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(blankBottom - 20)

    await scrollToSection(page, 3, 120)
    await expect.poll(async () => {
      const { height, viewportHeight } = await sectionMetrics(page, 3)
      return height / viewportHeight
    }).toBeGreaterThan(3)
    const longMetrics = await sectionMetrics(page, 3)
    const before = await scrollTop(page)
    await page.mouse.wheel(0, 620)
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(before + 300)
    const viewportCenter = await scrollTop(page) + longMetrics.viewportHeight / 2
    expect(viewportCenter).toBeLessThan(longMetrics.bottom)

    await page.locator('.continuous-ebook').evaluate((element: HTMLElement) => {
      element.scrollTop = element.scrollHeight
      element.dispatchEvent(new Event('scroll'))
    })
    await expect.poll(async () => (await sectionState(page, 0)).hasFrame).toBe(false)
    const preservedFirstHeight = (await sectionState(page, 0)).height
    expect(preservedFirstHeight).toBeGreaterThanOrEqual(160)
    expect(await loadedFrameCount(page)).toBeLessThanOrEqual(7)

    await scrollToSection(page, 0)
    await expect.poll(() => visibleChapterText(page)).toContain('SHORT-CHAPTER-START')
    const reloadedFirst = await sectionState(page, 0)
    expect(reloadedFirst.hasFrame).toBe(true)
    expect(Math.abs(reloadedFirst.height - preservedFirstHeight)).toBeLessThan(30)
    expect(pageErrors.map(error => error.message)).toEqual([])
  } finally {
    await context.close()
  }
}

async function visibleChapterText(page: Page) {
  return page.locator('.continuous-ebook').evaluate((container: HTMLElement) => {
    const viewport = container.getBoundingClientRect()
    return [...container.querySelectorAll<HTMLElement>('.continuous-section')]
      .filter(section => {
        const rect = section.getBoundingClientRect()
        return rect.bottom > viewport.top && rect.top < viewport.bottom
      })
      .map(section => section.querySelector('iframe')?.contentDocument?.body?.innerText || '')
      .join('\n')
  })
}

async function loadedFrameCount(page: Page) {
  return page.locator('.continuous-section iframe').count()
}

async function scrollTop(page: Page) {
  return page.locator('.continuous-ebook').evaluate((element: HTMLElement) => element.scrollTop)
}

async function sectionHeight(page: Page, index: number) {
  return page.locator('.continuous-section').nth(index).evaluate((element: HTMLElement) => element.offsetHeight)
}

async function sectionBottom(page: Page, index: number) {
  return page.locator('.continuous-section').nth(index).evaluate((element: HTMLElement) => element.offsetTop + element.offsetHeight)
}

async function scrollToSection(page: Page, index: number, offset = 0) {
  await page.locator('.continuous-ebook').evaluate((container: HTMLElement, args) => {
    const section = container.querySelectorAll<HTMLElement>('.continuous-section')[args.index]
    if (!section) throw new Error(`Missing continuous section ${args.index}`)
    container.scrollTop = section.offsetTop + args.offset
    container.dispatchEvent(new Event('scroll'))
  }, { index, offset })
  await expect.poll(async () => (await sectionState(page, index)).hasFrame).toBe(true)
}

async function sectionMetrics(page: Page, index: number) {
  return page.locator('.continuous-ebook').evaluate((container: HTMLElement, targetIndex) => {
    const section = container.querySelectorAll<HTMLElement>('.continuous-section')[targetIndex]
    if (!section) throw new Error(`Missing continuous section ${targetIndex}`)
    return {
      height: section.offsetHeight,
      bottom: section.offsetTop + section.offsetHeight,
      viewportHeight: container.clientHeight,
    }
  }, index)
}

async function sectionState(page: Page, index: number) {
  return page.locator('.continuous-section').nth(index).evaluate((element: HTMLElement) => ({
    hasFrame: Boolean(element.querySelector('iframe')),
    height: element.offsetHeight,
  }))
}

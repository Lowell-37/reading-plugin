import { expect, test, type Locator, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { launchExtension } from './helpers/extension-launch'

const epub = resolve('tests/fixtures/books/alice.epub')

for (const edition of [
  { name: 'root', path: resolve('.') },
  { name: '@wxt WXT', path: resolve('.output/chrome-mv3') },
]) {
  test.describe(edition.name, () => {
    test('opens the book picker from both entry points with mouse and keyboard', async () => {
      const { context, page, pageErrors } = await launchExtension(edition.path)
      try {
        for (const id of ['open-button', 'hero-open-button']) {
          const trigger = page.locator(`#${id}`)
          for (const activation of ['click', 'Enter', 'Space'] as const) {
            await test.step(`${id}: ${activation}`, async () => {
              const chooser = await openChooser(page, trigger, activation)
              const shouldRead = id === 'hero-open-button' && activation === 'Space'
              await chooser.setFiles(shouldRead ? epub : [])
            })
          }
        }
        await expectAliceOpen(page)
        expect(pageErrors.map(error => error.message)).toEqual([])
      } finally {
        await context.close()
      }
    })

    test('reopens the book picker directly from a PDF error', async () => {
      const { context, page, pageErrors } = await launchExtension(edition.path)
      try {
        await page.locator('#file-input').setInputFiles({
          name: 'broken.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.7\ntruncated'),
        })
        await expect(page.locator('#loading-view')).toHaveAttribute('data-state', 'error')
        const chooser = await openChooser(page, page.getByRole('button', { name: '重新选择文件' }), 'Enter')
        await chooser.setFiles(epub)
        await expectAliceOpen(page)
        expect(pageErrors.map(error => error.message)).toEqual([])
      } finally {
        await context.close()
      }
    })
  })
}

async function openChooser(page: Page, trigger: Locator, activation: 'click' | 'Enter' | 'Space') {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10_000 }),
    activation === 'click' ? trigger.click() : trigger.press(activation),
  ])
  expect(await chooser.element().getAttribute('id')).toBe('file-input')
  return chooser
}

async function expectAliceOpen(page: Page) {
  await expect(page.locator('#reader-view')).toBeVisible()
  await expect(page.locator('#loading-view')).toBeHidden()
  await expect(page.locator('#sidebar-title')).toContainText(/Alice/i)
  await expect(page.locator('#toc button').nth(2)).toBeAttached()
}

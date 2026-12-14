// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, describe, expect, test, vi } from 'vitest'
import App from '../entrypoints/reader/App.vue'
import TocSidebar from '../entrypoints/reader/components/TocSidebar.vue'
import { useReaderStore } from '../entrypoints/reader/stores/reader'
import { useSettingsStore } from '../entrypoints/reader/stores/settings'
import { useMigrationStore } from '../entrypoints/reader/stores/migration'
import { useLibraryStore } from '../entrypoints/reader/stores/library'
import { useEbookSessionStore } from '../entrypoints/reader/stores/ebook-session'
import type { EbookSessionCallbacks, EbookSessionError, EbookSessionSnapshot } from '../entrypoints/reader/ebook-session-port'
import { usePdfSessionStore } from '../entrypoints/reader/stores/pdf-session'
import { usePdfSearchStore } from '../entrypoints/reader/stores/pdf-search'
import type { PdfSessionError, PdfSessionSnapshot } from '../entrypoints/reader/pdf-session-port'
import type { BookRecord } from '../src/core/types'

afterEach(() => {
  localStorage.clear()
  document.body.replaceChildren()
  document.body.className = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Vue reader shell', () => {
  test('restored collapsed header stays visible on the bookshelf and reapplies in a book', async () => {
    localStorage.setItem('quiet-reader-settings', JSON.stringify({ headerCollapsed: true }))
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const reader = useReaderStore(pinia)

    expect(document.body.classList.contains('header-collapsed')).toBe(false)
    reader.applyReaderState({ isReading: true })
    await nextTick()
    expect(document.body.classList.contains('header-collapsed')).toBe(true)
    reader.applyReaderState({ isReading: false })
    await nextTick()
    expect(document.body.classList.contains('header-collapsed')).toBe(false)

    wrapper.unmount()
  })
  test('renders all legacy reader integration points through components', () => {
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    for (const id of [
      'app-header', 'welcome-view', 'book-grid', 'reader-view', 'toc',
      'settings-panel', 'tools-panel', 'selection-ai-menu', 'file-input',
    ]) {
      expect(wrapper.find(`#${id}`).exists()).toBe(true)
    }
    wrapper.unmount()
  })

  test('Pinia stores runtime UI state without owning persisted books', () => {
    const pinia = createPinia()
    const store = useReaderStore(pinia)
    expect(store.$state).toEqual({
      title: '未命名书籍',
      chapter: '开始',
      progress: 0,
      isReading: false,
      activePanel: null,
      filePickerRequest: 0,
    })
    expect('books' in store.$state).toBe(false)
    expect('annotations' in store.$state).toBe(false)
  })

  test('projects structured reader state updates into Pinia', () => {
    const pinia = createPinia()
    const store = useReaderStore(pinia)

    store.applyReaderState({ title: '海边的卡夫卡', isReading: true })
    store.applyReaderState({ chapter: '第一章', progress: 0.375 })
    store.requestPanel('toc')

    expect(store.$state).toEqual({
      title: '海边的卡夫卡',
      chapter: '第一章',
      progress: 0.375,
      isReading: true,
      activePanel: 'toc',
      filePickerRequest: 0,
    })
  })

  test('projects ebook snapshots into the legacy reader shell without changing its active panel', () => {
    const pinia = createPinia()
    const store = useReaderStore(pinia)
    store.requestPanel('toc')

    store.applyEbookSessionSnapshot(ebookSnapshot({
      title: 'WXT ebook',
      chapter: 'Chapter two',
      progress: 0.5,
      status: 'ready',
    }))

    expect(store.$state).toEqual({
      title: 'WXT ebook',
      chapter: 'Chapter two',
      progress: 0.5,
      isReading: true,
      activePanel: 'toc',
      filePickerRequest: 0,
    })
  })

  test('projects PDF snapshots into the legacy reader shell without changing its active panel', () => {
    const pinia = createPinia()
    const store = useReaderStore(pinia)
    store.requestPanel('toc')

    store.applyPdfSessionSnapshot(pdfSnapshot({
      title: 'WXT PDF',
      page: 7,
      pageCount: 20,
      progress: 0.32,
      status: 'ready',
    }))

    expect(store.$state).toEqual({
      title: 'WXT PDF',
      chapter: '第 7 页 / 共 20 页',
      progress: 0.32,
      isReading: true,
      activePanel: 'toc',
      filePickerRequest: 0,
    })
  })

  test('names the brand button for the library and every active reader session', async () => {
    const pinia = createPinia()
    const ebook = useEbookSessionStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#home-button').attributes('aria-label')).toBe('静读书架')
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    await nextTick()
    expect(wrapper.find('#home-button').attributes('aria-label')).toBe('返回书架')

    ebook.record = null
    pdf.record = { id: 'bad-pdf', name: 'bad.pdf', format: 'pdf' }
    pdf.status = 'error'
    await nextTick()
    expect(wrapper.find('#home-button').attributes('aria-label')).toBe('返回书架')

    pdf.record = null
    await nextTick()
    expect(wrapper.find('#home-button').attributes('aria-label')).toBe('静读书架')
    wrapper.unmount()
  })

  test('routes ebook TOC, navigation, close, and flow controls through the ebook session store', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    const library = useLibraryStore(pinia)
    const load = vi.spyOn(library, 'load').mockResolvedValue(undefined)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'ready'
    ebook.flow = 'paginated'
    ebook.toc = [{ label: 'First chapter', href: '/6/2' }]
    reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'ready', toc: ebook.toc }))
    const goTo = vi.spyOn(ebook, 'goTo').mockResolvedValue(undefined)
    const navigate = vi.spyOn(ebook, 'navigate').mockResolvedValue(undefined)
    const close = vi.spyOn(ebook, 'close').mockResolvedValue(undefined)
    const applySettings = vi.spyOn(ebook, 'applySettings').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#reader-view').classes()).toContain('ebook-session-active')
    expect(wrapper.find('#reader-view').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#reader-stage').attributes('aria-keyshortcuts')).toBe('ArrowLeft ArrowRight PageUp PageDown')
    expect(wrapper.find('#welcome-view').attributes('hidden')).toBeDefined()
    expect(document.body.classList).toContain('is-reading')
    expect(wrapper.find('#ebook-host').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#pdf-viewport').attributes('hidden')).toBeDefined()
    expect(wrapper.findAll('#toc button')).toHaveLength(1)
    expect(wrapper.find('#prev-button').attributes()).toMatchObject({
      'aria-controls': 'ebook-host', 'aria-keyshortcuts': 'ArrowLeft PageUp',
    })
    expect(wrapper.find('#next-button').attributes()).toMatchObject({
      'aria-controls': 'ebook-host', 'aria-keyshortcuts': 'ArrowRight PageDown',
    })

    await wrapper.find('#sidebar-button').trigger('click')
    await wrapper.find('#toc button').trigger('click')
    await wrapper.find('#prev-button').trigger('click')
    await wrapper.find('#next-button').trigger('click')
    await wrapper.find('[data-flow="scrolled"]').trigger('click')
    await wrapper.find('#home-button').trigger('click')
    await Promise.resolve()
    await Promise.resolve()

    expect(goTo).toHaveBeenCalledTimes(1)
    expect(goTo).toHaveBeenCalledWith('/6/2')
    expect(navigate).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenNthCalledWith(1, -1)
    expect(navigate).toHaveBeenNthCalledWith(2, 1)
    expect(applySettings).toHaveBeenCalledTimes(1)
    expect(applySettings).toHaveBeenCalledWith(expect.objectContaining({ flow: 'scrolled' }))
    expect(close).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
    expect(consoleError).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  test('derives the PDF workspace from its snapshot and routes every PDF control through the PDF store', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    const library = useLibraryStore(pinia)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    pdf.record = { id: 'pdf', name: 'manual.pdf', format: 'pdf' }
    pdf.status = 'ready'
    pdf.title = 'PDF manual'
    pdf.page = 3
    pdf.pageCount = 9
    pdf.progress = 0.25
    pdf.zoom = 1.2
    pdf.outline = [{
      label: 'Part one', page: 1, children: [{
        label: 'Chapter two', page: 3, children: [{ label: 'Section four', page: 4 }],
      }],
    }]
    reader.applyPdfSessionSnapshot(pdfSnapshot({
      status: 'ready', title: pdf.title, page: pdf.page, pageCount: pdf.pageCount,
      progress: pdf.progress, zoom: pdf.zoom, outline: pdf.outline,
    }))
    const goTo = vi.spyOn(pdf, 'goTo').mockResolvedValue(undefined)
    const navigate = vi.spyOn(pdf, 'navigate').mockResolvedValue(undefined)
    const setZoom = vi.spyOn(pdf, 'setZoom').mockResolvedValue(undefined)
    const close = vi.spyOn(pdf, 'close').mockResolvedValue(undefined)
    const load = vi.spyOn(library, 'load').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#reader-view').classes()).toContain('pdf-session-active')
    expect(wrapper.find('#reader-stage').attributes('aria-keyshortcuts')).toBe('ArrowLeft ArrowRight PageUp PageDown')
    expect(wrapper.find('#ebook-host').attributes('hidden')).toBeDefined()
    expect(wrapper.find('#pdf-viewport').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#pdf-page-jump').attributes('hidden')).toBeUndefined()
    expect((wrapper.find('#pdf-page-input').element as HTMLInputElement).value).toBe('3')
    expect(wrapper.find('#pdf-page-jump').attributes()).toMatchObject({ role: 'group', 'aria-label': 'PDF 页码跳转' })
    expect(wrapper.find('#pdf-page-input').attributes()).toMatchObject({
      'aria-controls': 'pdf-viewport', 'aria-describedby': 'pdf-page-total', 'aria-valuetext': '第 3 页，共 9 页',
    })
    expect(wrapper.find('#pdf-page-total').attributes()).toMatchObject({ role: 'status', 'aria-label': '共 9 页' })
    expect(wrapper.find('#pdf-page-total').text()).toBe('/ 9')
    expect(wrapper.find('#pdf-zoom-label').text()).toBe('120%')
    expect(wrapper.find('#pdf-toolbar').attributes()).toMatchObject({ role: 'group', 'aria-label': 'PDF 缩放' })
    expect(wrapper.find('#pdf-zoom-label').attributes()).toMatchObject({
      role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'aria-label': 'PDF 缩放比例',
    })
    for (const selector of ['#pdf-zoom-out', '#pdf-zoom-in', '#pdf-fit-width']) {
      expect(wrapper.find(selector).attributes('aria-controls')).toBe('pdf-viewport')
    }
    expect(wrapper.find('#prev-button').attributes()).toMatchObject({
      'aria-controls': 'pdf-viewport', 'aria-keyshortcuts': 'ArrowLeft PageUp',
    })
    expect(wrapper.find('#next-button').attributes()).toMatchObject({
      'aria-controls': 'pdf-viewport', 'aria-keyshortcuts': 'ArrowRight PageDown',
    })
    expect(wrapper.find('#progress-slider').attributes('aria-valuetext')).toBe('25%，第 3 页，共 9 页')
    expect(wrapper.findAll('#toc button').map(button => button.text())).toEqual(['Part one', 'Chapter two', 'Section four'])
    expect(wrapper.find('#toc-count').text()).toBe('3 项')
    expect(wrapper.find('#toc').attributes()).toMatchObject({ 'aria-label': '章节目录', 'aria-describedby': 'toc-count' })
    expect(wrapper.find('#toc-count').attributes('aria-label')).toBe('目录共 3 项')
    expect(wrapper.find('#toc-status').attributes()).toMatchObject({
      role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
    })
    expect(wrapper.find('#toc-status').text()).toBe('目录共 3 项')
    expect(wrapper.find('#sidebar').element.contains(wrapper.find('#toc-status').element)).toBe(false)

    const legacyControl = vi.fn()
    for (const selector of ['#prev-button', '#next-button', '#pdf-page-input', '#progress-slider', '#pdf-zoom-in']) {
      wrapper.find(selector).element.addEventListener(selector === '#pdf-page-input' ? 'change' : selector === '#progress-slider' ? 'input' : 'click', legacyControl)
    }
    const legacyKeyboard = vi.fn()
    window.addEventListener('keydown', legacyKeyboard)
    await wrapper.findAll('#toc button')[2]!.trigger('click')
    await wrapper.find('#prev-button').trigger('click')
    await wrapper.find('#next-button').trigger('click')
    const input = wrapper.find<HTMLInputElement>('#pdf-page-input')
    input.element.value = '7'
    await input.trigger('change')
    const slider = wrapper.find<HTMLInputElement>('#progress-slider')
    slider.element.value = '0.5'
    await slider.trigger('input')
    await wrapper.find('#pdf-zoom-out').trigger('click')
    await wrapper.find('#pdf-zoom-in').trigger('click')
    await wrapper.find('#pdf-fit-width').trigger('click')
    await wrapper.find('#home-button').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))

    expect(goTo).toHaveBeenNthCalledWith(1, 4)
    expect(goTo).toHaveBeenNthCalledWith(2, 7)
    expect(goTo).toHaveBeenNthCalledWith(3, 5)
    expect(navigate).toHaveBeenNthCalledWith(1, -1)
    expect(navigate).toHaveBeenNthCalledWith(2, 1)
    expect(navigate).toHaveBeenNthCalledWith(3, 1)
    expect(setZoom).toHaveBeenNthCalledWith(1, 1.1)
    expect(setZoom).toHaveBeenNthCalledWith(2, 1.3)
    expect(setZoom).toHaveBeenNthCalledWith(3, 1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
    expect(legacyControl).not.toHaveBeenCalled()
    expect(legacyKeyboard).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
    window.removeEventListener('keydown', legacyKeyboard)
    wrapper.unmount()
  })

  test('reader chrome is projected without querying its owned DOM nodes', () => {
    const ownedIds = new Set([
      'welcome-view', 'ebook-host', 'pdf-viewport',
      'loading-view', 'loading-title', 'loading-detail', 'loading-actions',
      'chapter-label', 'progress-slider', 'progress-label',
      'pdf-page-jump', 'pdf-page-input', 'pdf-page-total',
      'pdf-toolbar', 'pdf-zoom-out', 'pdf-zoom-in', 'pdf-fit-width', 'pdf-zoom-label',
    ])
    const nativeGetElementById = document.getElementById.bind(document)
    vi.spyOn(document, 'getElementById').mockImplementation(id => {
      if (ownedIds.has(id)) throw new Error(`Imperative reader chrome lookup: ${id}`)
      return nativeGetElementById(id)
    })
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'pdf', name: 'manual.pdf', format: 'pdf' }
    pdf.status = 'ready'
    pdf.page = 3
    pdf.pageCount = 9
    pdf.progress = 0.25
    pdf.zoom = 1.2
    reader.applyPdfSessionSnapshot(pdfSnapshot({
      status: 'ready', page: 3, pageCount: 9, progress: 0.25, zoom: 1.2,
    }))

    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#pdf-page-total').text()).toBe('/ 9')
    expect(wrapper.find('#progress-slider').attributes('aria-valuetext')).toBe('25%，第 3 页，共 9 页')
    expect(wrapper.find('#pdf-zoom-label').text()).toBe('120%')
    wrapper.unmount()
  })

  test('does not reannounce an unchanged PDF page total during page and zoom updates', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'pdf', name: 'manual.pdf', format: 'pdf' }
    pdf.status = 'ready'
    pdf.page = 3
    pdf.pageCount = 9
    pdf.progress = 0.25
    pdf.zoom = 1.2
    reader.applyPdfSessionSnapshot(pdfSnapshot({ status: 'ready', page: 3, pageCount: 9, progress: 0.25, zoom: 1.2 }))
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const mutations: MutationRecord[] = []
    const observer = new MutationObserver(records => mutations.push(...records))
    observer.observe(wrapper.find('#pdf-page-total').element, { childList: true, characterData: true, subtree: true })

    pdf.page = 4
    pdf.progress = 0.375
    pdf.zoom = 1.3
    await nextTick()
    await Promise.resolve()

    observer.disconnect()
    expect(mutations).toHaveLength(0)
    wrapper.unmount()
  })

  test('Vue exclusively handles PDF search and renders navigable results', async () => {
    const pinia = createPinia()
    const pdf = usePdfSessionStore(pinia)
    const search = usePdfSearchStore(pinia)
    pdf.record = { id: 'search-pdf', name: 'search.pdf', format: 'pdf' }
    pdf.status = 'ready'
    pdf.generation = 1
    pdf.pageCount = 1
    pdf.zoom = 1
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const layer = document.createElement('div')
    layer.className = 'textLayer'
    const span = document.createElement('span')
    span.textContent = 'Before. A needle sentence. After.'
    layer.append(span)
    document.querySelector('#pdf-pages')!.append(layer)
    vi.spyOn(pdf, 'readRenderedTextLayer').mockReturnValue(layer)
    const goTo = vi.spyOn(pdf, 'goTo').mockResolvedValue(undefined)
    const legacySubmit = vi.fn()
    const form = wrapper.find<HTMLFormElement>('#search-form').element
    form.addEventListener('submit', legacySubmit)
    await wrapper.find<HTMLInputElement>('#search-input').setValue('needle')
    const event = new Event('submit', { bubbles: true, cancelable: true })

    form.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(legacySubmit).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(search.status).toBe('ready'))
    expect(wrapper.find('#search-status').text()).toBe('找到 1 处结果')
    expect(wrapper.find('.search-result strong').text()).toBe('第 1 页')
    expect(wrapper.find('.search-result span').text()).toBe('A needle sentence.')
    await wrapper.find('.search-result').trigger('click')
    expect(goTo).toHaveBeenCalledWith(1)
    wrapper.unmount()
  })

  test('exposes book search controls, status and results to assistive technologies', () => {
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#search-form').attributes()).toMatchObject({ role: 'search', 'aria-label': '书内搜索' })
    expect(wrapper.find('#search-input').attributes()).toMatchObject({
      'aria-label': '搜索书中内容',
      'aria-describedby': 'search-status',
      'aria-controls': 'search-results',
    })
    expect(wrapper.find('#search-status').attributes('role')).toBe('status')
    expect(wrapper.find('#search-results').attributes()).toMatchObject({ role: 'region', 'aria-label': '搜索结果' })

    wrapper.unmount()
  })

  test('clears PDF search marks only inside the mounted workspace', async () => {
    const unrelatedPages = document.createElement('div')
    unrelatedPages.id = 'pdf-pages'
    unrelatedPages.innerHTML = '<div class="textLayer"><span class="pdf-search-match">Unrelated</span></div>'
    document.body.append(unrelatedPages)
    const pinia = createPinia()
    const pdf = usePdfSessionStore(pinia)
    const search = usePdfSearchStore(pinia)
    pdf.record = { id: 'search-pdf', name: 'search.pdf', format: 'pdf' }
    pdf.status = 'ready'
    pdf.pageCount = 1
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    let mounted = true
    try {
      const layer = document.createElement('div')
      layer.className = 'textLayer'
      layer.innerHTML = '<span>A needle sentence.</span>'
      wrapper.get('#pdf-pages').element.append(layer)
      vi.spyOn(pdf, 'readRenderedTextLayer').mockReturnValue(layer)

      await search.run('needle')
      expect(layer.querySelector('.pdf-search-match')).not.toBeNull()
      search.clear()
      expect(layer.querySelector('.pdf-search-match')).toBeNull()
      expect(unrelatedPages.querySelector('.pdf-search-match')).not.toBeNull()

      await search.run('needle')
      wrapper.unmount()
      mounted = false
      expect(layer.querySelector('.pdf-search-match')).toBeNull()
      expect(unrelatedPages.querySelector('.pdf-search-match')).not.toBeNull()
    } finally {
      if (mounted) wrapper.unmount()
      unrelatedPages.remove()
    }
  })

  test('Vue handles ebook search and navigates to the selected result', async () => {
    const pinia = createPinia()
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'ebook-search', name: 'book.epub', format: 'epub' }
    ebook.status = 'ready'
    const search = vi.spyOn(ebook, 'search').mockResolvedValue({
      results: [{ section: 0, label: 'Chapter one', offset: 7, length: 7, context: { text: 'A chapter begins.', start: 0, end: 17, matchStart: 2, matchEnd: 9 }, locator: 'cfi:chapter' }],
      total: 1,
      errors: [],
    })
    const goTo = vi.spyOn(ebook, 'goTo').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const legacySubmit = vi.fn()
    const form = wrapper.find<HTMLFormElement>('#search-form').element
    form.addEventListener('submit', legacySubmit)
    await wrapper.find<HTMLInputElement>('#search-input').setValue('chapter')
    const event = new Event('submit', { bubbles: true, cancelable: true })

    form.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(legacySubmit).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(wrapper.find('#search-status').text()).toBe('找到 1 处结果'))
    expect(search).toHaveBeenCalled()
    expect(wrapper.find('.search-result strong').text()).toBe('Chapter one')
    await wrapper.find('.search-result').trigger('click')
    expect(goTo).toHaveBeenCalledWith('cfi:chapter')
    wrapper.unmount()
  })

  test('prevents search form navigation while an ebook is loading', () => {
    const pinia = createPinia()
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'loading-ebook', name: 'book.epub', format: 'epub' }
    ebook.status = 'loading'
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const form = wrapper.find<HTMLFormElement>('#search-form').element
    const event = new Event('submit', { bubbles: true, cancelable: true })

    form.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    wrapper.unmount()
  })

  test('leaves Escape and unrelated keys available while a PDF session is active', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'pdf-keyboard', name: 'manual.pdf', format: 'pdf' }
    pdf.status = 'ready'
    reader.applyPdfSessionSnapshot(pdfSnapshot({ status: 'ready' }))
    reader.requestPanel('tools')
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const rootKeyboard = vi.fn()
    window.addEventListener('keydown', rootKeyboard)

    try {
      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      window.dispatchEvent(escape)
      const unrelated = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true })
      window.dispatchEvent(unrelated)

      expect(reader.activePanel).toBeNull()
      expect(escape.defaultPrevented).toBe(false)
      expect(unrelated.defaultPrevented).toBe(false)
      expect(rootKeyboard).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('keydown', rootKeyboard)
      wrapper.unmount()
    }
  })

  test('routes reading keys to the active WXT ebook session', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'ebook-keyboard', name: 'keyboard.epub', format: 'epub' }
    ebook.status = 'ready'
    reader.applyReaderState({ isReading: true })
    const navigate = vi.spyOn(ebook, 'navigate').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const event = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true })

    window.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(navigate).toHaveBeenCalledWith(1)
    wrapper.unmount()
  })

  for (const format of ['epub', 'pdf'] as const) {
    test(`preserves modified, composing and consumed keys in the ${format} reader`, () => {
      const pinia = createPinia()
      const reader = useReaderStore(pinia)
      const session = format === 'pdf' ? usePdfSessionStore(pinia) : useEbookSessionStore(pinia)
      session.record = { id: 'keyboard', name: `keyboard.${format}`, format }
      session.status = 'ready'
      reader.applyReaderState({ isReading: true })
      const navigate = vi.spyOn(session, 'navigate').mockResolvedValue(undefined)
      const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
      try {
        for (const options of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }, { isComposing: true }]) {
          const event = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true, ...options })
          window.dispatchEvent(event)
          expect(event.defaultPrevented).toBe(false)
        }
        const consumed = new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true })
        consumed.preventDefault()
        window.dispatchEvent(consumed)
        expect(navigate).not.toHaveBeenCalled()

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true }))
        expect(navigate).toHaveBeenCalledExactlyOnceWith(1)
      } finally { wrapper.unmount() }
    })
  }

  test('does not route reading keys while the WXT workspace is inactive', async () => {
    const pinia = createPinia()
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'ebook-inactive', name: 'inactive.epub', format: 'epub' }
    ebook.status = 'ready'
    const navigate = vi.spyOn(ebook, 'navigate').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })

    window.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  test('does not navigate a WXT PDF session while a panel is open', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'pdf-panel-keyboard', name: 'panel.pdf', format: 'pdf' }
    pdf.status = 'ready'
    reader.applyPdfSessionSnapshot(pdfSnapshot({ status: 'ready' }))
    reader.requestPanel('tools')
    const navigate = vi.spyOn(pdf, 'navigate').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })

    window.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  test('does not route reading keys while a contenteditable descendant has focus', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'ebook-editable-focus', name: 'editable.epub', format: 'epub' }
    ebook.status = 'ready'
    reader.applyReaderState({ isReading: true })
    const navigate = vi.spyOn(ebook, 'navigate').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const host = document.createElement('div')
    const shadow = host.attachShadow({ mode: 'open' })
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    shadow.append(editable)
    document.body.append(host)
    editable.focus()
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })

    window.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
    host.remove()
    wrapper.unmount()
  })

  test('removes PDF toolbar listeners when the workspace unmounts before a remount', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'pdf-cleanup', name: 'manual.pdf', format: 'pdf' }
    pdf.status = 'ready'
    pdf.zoom = 1.2
    reader.applyPdfSessionSnapshot(pdfSnapshot({ status: 'ready', zoom: 1.2 }))
    const setZoom = vi.spyOn(pdf, 'setZoom').mockResolvedValue(undefined)
    const first = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const removedButton = first.find<HTMLButtonElement>('#pdf-zoom-in').element

    first.unmount()
    removedButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

    expect(setZoom).not.toHaveBeenCalled()

    const remount = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    try {
      await remount.find('#pdf-zoom-in').trigger('click')
      expect(setZoom).toHaveBeenCalledTimes(1)
      expect(setZoom).toHaveBeenCalledWith(1.3)
    } finally {
      remount.unmount()
    }
  })

  test('keeps a PDF open failure recoverable through the Vue close action without exposing diagnostics', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    const library = useLibraryStore(pinia)
    const unsafe = 'engine details <script>steal()</script>'
    const error: PdfSessionError = {
      code: 'parse', title: '无法解析 PDF', detail: '文件内容无法解析。请确认文件完整后重试。', diagnostic: unsafe,
    }
    pdf.record = { id: 'bad-pdf', name: 'bad.pdf', format: 'pdf' }
    pdf.status = 'error'
    pdf.error = error
    reader.applyPdfSessionSnapshot(pdfSnapshot({ status: 'error', error }))
    const close = vi.spyOn(pdf, 'close').mockResolvedValue(undefined)
    const load = vi.spyOn(library, 'load').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#reader-view').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#loading-view').attributes('data-state')).toBe('error')
    expect(wrapper.find('#loading-view').attributes()).toMatchObject({
      role: 'alert', 'aria-live': 'assertive', 'aria-atomic': 'true',
      'aria-labelledby': 'loading-title', 'aria-describedby': 'loading-detail',
    })
    expect(wrapper.find('#loading-title').text()).toBe(error.title)
    expect(wrapper.find('#loading-detail').text()).toBe(error.detail)
    expect(wrapper.find('#reader-stage').attributes('aria-busy')).toBeUndefined()
    expect(wrapper.find('#toc-status').text()).toBe('')
    expect(wrapper.text()).not.toContain(unsafe)

    await wrapper.find('#loading-library-button').trigger('click')

    expect(close).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  test('uses the Vue ebook session status to hide its ready loader without taking over the legacy loader', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'loading'
    reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'loading' }))
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#loading-view').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#loading-view').attributes()).toMatchObject({
      role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
      'aria-labelledby': 'loading-title', 'aria-describedby': 'loading-detail',
    })
    expect(wrapper.find('#reader-stage').attributes('aria-busy')).toBe('true')
    ebook.status = 'ready'
    await wrapper.vm.$nextTick()
    expect(wrapper.find('#loading-view').attributes('hidden')).toBeDefined()
    expect(wrapper.find('#reader-stage').attributes('aria-busy')).toBeUndefined()

    ebook.record = null
    await wrapper.vm.$nextTick()
    expect(wrapper.find('#reader-stage').attributes('aria-busy')).toBeUndefined()
    const loader = wrapper.find('#loading-view').element as HTMLElement
    loader.hidden = false
    reader.applyReaderState({ isReading: true })
    await wrapper.vm.$nextTick()
    expect(loader.hidden).toBe(false)
    loader.hidden = true
    reader.applyReaderState({ chapter: 'PDF page 2' })
    await wrapper.vm.$nextTick()
    expect(loader.hidden).toBe(true)
    wrapper.unmount()
  })

  test('keeps an active ebook error visible with safe loader details and recovery actions', () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    const error = ebookError('parse', 'EPUB manifest is unreadable')
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'error'
    ebook.error = error
    reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'error', error }))
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(reader.isReading).toBe(false)
    expect(wrapper.find('#reader-view').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#loading-view').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#loading-view').attributes('data-state')).toBe('error')
    expect(wrapper.find('#loading-title').text()).toBe('无法解析这本书')
    expect(wrapper.find('#loading-detail').text()).toBe('文件内容无法解析。请确认文件完整后重试。')
    expect(wrapper.find('#loading-actions').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('#loading-library-button').exists()).toBe(true)
    expect(wrapper.find('#loading-retry-button').exists()).toBe(true)
    wrapper.unmount()
  })

  test('renders only code-mapped ebook error copy when diagnostics contain hostile engine text', () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    const rawEngineMessage = 'engine says <script>steal()</script> while parsing chapter 7'
    const error = {
      code: 'parse',
      title: '无法解析这本书',
      detail: '文件内容无法解析。请确认文件完整后重试。',
      diagnostic: rawEngineMessage,
    } as unknown as EbookSessionError
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'error'
    ebook.error = error
    reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'error', error }))
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#loading-title').text()).toBe('无法解析这本书')
    expect(wrapper.find('#loading-detail').text()).toBe('文件内容无法解析。请确认文件完整后重试。')
    expect(wrapper.text()).not.toContain(rawEngineMessage)
    wrapper.unmount()
  })

  test('uses Vue recovery controls to clear an ebook error before returning or retrying', async () => {
    const nativeGetElementById = document.getElementById.bind(document)
    vi.spyOn(document, 'getElementById').mockImplementation(id => {
      if (id === 'file-input') throw new Error('Global book input lookup')
      return nativeGetElementById(id)
    })
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    const library = useLibraryStore(pinia)
    const settings = useSettingsStore(pinia)
    const error = ebookError('parse', 'EPUB manifest is unreadable')
    let callbacks!: EbookSessionCallbacks
    let resolveOpening!: () => void
    const open = vi.fn(() => new Promise<void>(resolve => { resolveOpening = resolve }))
    ebook.attachPort(nextCallbacks => {
      callbacks = nextCallbacks
      return {
        open,
        close: vi.fn().mockResolvedValue(undefined),
        goTo: vi.fn().mockResolvedValue(undefined),
        navigate: vi.fn().mockResolvedValue(undefined),
        search: vi.fn().mockResolvedValue({ results: [], errors: [], total: 0 }),
        consumeSelection: vi.fn().mockReturnValue(null),
        setAnnotations: vi.fn().mockResolvedValue(undefined),
        setFlow: vi.fn().mockResolvedValue(undefined),
        applySettings: vi.fn().mockResolvedValue(undefined),
        flushProgress: vi.fn().mockResolvedValue(undefined),
        destroy: vi.fn(),
      }
    })
    const showError = () => {
      ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
      ebook.status = 'error'
      ebook.error = error
      reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'error', error }))
    }
    const load = vi.spyOn(library, 'load').mockResolvedValue(undefined)
    showError()
    reader.requestPanel('toc')
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const legacyReturn = vi.fn()
    wrapper.find('#loading-library-button').element.addEventListener('click', legacyReturn)

    await wrapper.find('#loading-library-button').trigger('click')

    expect(legacyReturn).not.toHaveBeenCalled()
    expect(ebook.record).toBeNull()
    expect(ebook.status).toBe('idle')
    expect(ebook.error).toBeNull()
    expect(reader.activePanel).toBeNull()
    expect(wrapper.find('#reader-view').attributes('hidden')).toBeDefined()
    expect(wrapper.find('#welcome-view').attributes('hidden')).toBeUndefined()
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1))

    const reopening = ebook.open(libraryRecord('reopened.epub', 0, new Blob(['reopened'])), settings.settings)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('#loading-view').attributes('hidden')).toBeUndefined()
    callbacks.onSnapshot(ebookSnapshot({ status: 'ready', generation: ebook.generation }))
    resolveOpening()
    await reopening
    await wrapper.vm.$nextTick()
    expect(wrapper.find('#loading-view').attributes('hidden')).toBeDefined()

    showError()
    await wrapper.vm.$nextTick()
    const picker = vi.spyOn(wrapper.find<HTMLInputElement>('#file-input').element, 'click')
    const legacyRetry = vi.fn()
    wrapper.find('#loading-retry-button').element.addEventListener('click', legacyRetry)
    await wrapper.find('#loading-retry-button').trigger('click')

    expect(legacyRetry).not.toHaveBeenCalled()
    expect(ebook.record).toBeNull()
    expect(ebook.status).toBe('idle')
    expect(ebook.error).toBeNull()
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    expect(picker).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  test('uses the Vue ebook session reader state for footer progress without taking over the legacy footer', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'ready'
    reader.applyEbookSessionSnapshot(ebookSnapshot({
      status: 'ready',
      chapter: 'Chapter five',
      progress: 0.375,
    }))
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#chapter-label').text()).toBe('Chapter five')
    expect((wrapper.find('#progress-slider').element as HTMLInputElement).value).toBe('0.375')
    expect(wrapper.find('#progress-label').text()).toBe('38%')
    expect(wrapper.find('#progress-slider').attributes('aria-valuetext')).toBe('38%，Chapter five')

    ebook.record = null
    await wrapper.vm.$nextTick()
    const chapter = wrapper.find('#chapter-label').element
    const slider = wrapper.find('#progress-slider').element as HTMLInputElement
    const label = wrapper.find('#progress-label').element
    chapter.textContent = '第 7 页'
    slider.value = '0.7'
    label.textContent = '70%'
    reader.applyReaderState({ chapter: 'reader store update', progress: 0.2 })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('#progress-slider').attributes('aria-valuetext')).toBeUndefined()
    expect(chapter.textContent).toBe('第 7 页')
    expect(slider.value).toBe('0.7')
    expect(label.textContent).toBe('70%')
    wrapper.unmount()
  })

  test('routes ebook progress input to a fractional session target', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'ready'
    reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'ready', progress: 0.2 }))
    const goTo = vi.spyOn(ebook, 'goTo').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const legacyInput = vi.fn()
    const slider = wrapper.find<HTMLInputElement>('#progress-slider')
    slider.element.addEventListener('input', legacyInput)
    slider.element.value = '0.8'

    await slider.trigger('input')

    expect(goTo).toHaveBeenCalledExactlyOnceWith({ fraction: 0.8 })
    expect(legacyInput).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  test('closes an active ebook panel and scrim before returning to the library', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    const library = useLibraryStore(pinia)
    vi.spyOn(library, 'load').mockResolvedValue(undefined)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'ready'
    reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'ready' }))
    reader.requestPanel('toc')
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#sidebar').classes()).toContain('open')
    expect(wrapper.find('#scrim').classes()).toContain('show')

    await wrapper.find('#home-button').trigger('click')

    expect(reader.activePanel).toBeNull()
    expect(wrapper.find('#sidebar').classes()).not.toContain('open')
    expect(wrapper.find('#scrim').classes()).not.toContain('show')
    wrapper.unmount()
  })

  test('tracks the nearest preceding PDF bookmark through nested and unsorted outlines', async () => {
    const pinia = createPinia()
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'outline', name: 'outline.pdf', format: 'pdf' }
    pdf.outline = [
      { label: 'Part one', page: 2, children: [
        { label: 'Introduction', page: 2 }, { label: 'Details', page: 5 },
      ] },
      { label: 'Introduction', page: 12 },
      { label: 'Earlier bookmark', page: 4 },
    ]
    pdf.page = 3
    const wrapper = mount(App, { global: { plugins: [pinia] } })
    try {
      expect(wrapper.findAll('#toc button.active')).toHaveLength(1)
      expect(wrapper.findAll('#toc button')[1]!.attributes('aria-current')).toBe('location')
      pdf.page = 8
      await nextTick()
      expect(wrapper.find('#toc button.active').text()).toBe('Details')
      pdf.page = 12
      await nextTick()
      expect(wrapper.findAll('#toc button.active')).toHaveLength(1)
      expect(wrapper.findAll('#toc button')[3]!.attributes('aria-current')).toBe('location')
      pdf.page = 1
      await nextTick()
      expect(wrapper.findAll('[aria-current]')).toHaveLength(0)
      pdf.outline = []
      pdf.page = 12
      await nextTick()
      expect(wrapper.findAll('#toc button.active')).toHaveLength(0)
    } finally { wrapper.unmount() }
  })

  test('leaves unresolved PDF bookmarks visible but unselectable', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'broken-outline', name: 'broken-outline.pdf', format: 'pdf' }
    pdf.outline = [
      { label: 'Real first page', page: 1 },
      { label: 'Missing destination', page: null, children: [{ label: 'Valid child', page: 2 }] },
    ]
    pdf.page = 1
    const goTo = vi.spyOn(pdf, 'goTo').mockResolvedValue(undefined)
    reader.requestPanel('toc')
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    try {
      const buttons = wrapper.findAll('#toc button')
      expect(buttons.map(button => button.text())).toEqual(['Real first page', 'Missing destination', 'Valid child'])
      expect(buttons[0]!.attributes('aria-current')).toBe('location')
      expect(buttons[1]!.attributes('disabled')).toBeDefined()
      expect(buttons[1]!.attributes('aria-current')).toBeUndefined()
      const invalidButton = buttons[1]!.element as HTMLButtonElement
      invalidButton.click()
      await nextTick()
      expect(reader.activePanel).toBe('toc')
      expect(goTo).not.toHaveBeenCalled()
      pdf.page = 2
      await nextTick()
      expect(buttons[2]!.attributes('aria-current')).toBe('location')
      expect(buttons[1]!.classes()).not.toContain('active')
      const validButton = buttons[2]!.element as HTMLButtonElement
      validButton.focus()
      await buttons[2]!.trigger('click')
      expect(goTo).toHaveBeenCalledWith(2)
      expect(reader.activePanel).toBeNull()
      expect(document.activeElement?.id).toBe('reader-stage')
    } finally { wrapper.unmount() }
  })

  test('marks the current nested chapter by href even when labels repeat', async () => {
    const pinia = createPinia()
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'nested', name: 'nested.epub', format: 'epub' }
    ebook.toc = [{ label: 'Part', href: 'part', subitems: [
      { label: 'Introduction', href: 'first' }, { label: 'Introduction', href: 'second' },
    ] }]
    ebook.activeTocHref = 'second'
    const wrapper = mount(App, { global: { plugins: [pinia] } })
    try {
      const buttons = wrapper.findAll('#toc button')
      expect(wrapper.findAll('#toc button.active')).toHaveLength(1)
      expect(buttons[2]!.attributes('aria-current')).toBe('location')
      expect(buttons[1]!.attributes('aria-current')).toBeUndefined()
      ebook.activeTocHref = 'first'
      await nextTick()
      expect(buttons[1]!.attributes('aria-current')).toBe('location')
      expect(buttons[2]!.classes()).not.toContain('active')
      ebook.activeTocHref = null
      await nextTick()
      expect(wrapper.findAll('#toc button.active')).toHaveLength(0)
      expect(wrapper.findAll('[aria-current]')).toHaveLength(0)
    } finally { wrapper.unmount() }
  })

  test('renders and routes every nested ebook TOC level', async () => {
    const pinia = createPinia()
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'ready'
    ebook.toc = [{
      label: 'Part one',
      href: '/6/2',
      subitems: [{
        label: 'Chapter one',
        href: '/6/4',
        subitems: [{ label: 'Section one', href: '/6/6' }],
      }],
    }]
    const goTo = vi.spyOn(ebook, 'goTo').mockResolvedValue(undefined)
    reader.requestPanel('toc')
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    const tocButtons = wrapper.findAll('#toc button')
    expect(tocButtons).toHaveLength(3)
    expect(tocButtons.map(button => button.text())).toEqual(['Part one', 'Chapter one', 'Section one'])
    expect(wrapper.find('#toc-count').text()).toBe('3 项')
    expect(wrapper.find('#toc').attributes()).toMatchObject({ 'aria-label': '章节目录', 'aria-describedby': 'toc-count' })
    expect(wrapper.find('#toc-count').attributes('aria-label')).toBe('目录共 3 项')
    expect(wrapper.find('#toc-status').attributes()).toMatchObject({
      role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
    })
    expect(wrapper.find('#toc-status').text()).toBe('目录共 3 项')
    expect(wrapper.find('#sidebar').element.contains(wrapper.find('#toc-status').element)).toBe(false)

    const sectionButton = tocButtons[2]!.element as HTMLButtonElement
    const focusReaderStage = vi.spyOn(wrapper.find('#reader-stage').element as HTMLElement, 'focus')
    sectionButton.focus()
    await tocButtons[2]!.trigger('click')

    expect(goTo).toHaveBeenCalledTimes(1)
    expect(goTo).toHaveBeenCalledWith('/6/6')
    expect(reader.activePanel).toBeNull()
    expect(focusReaderStage).toHaveBeenCalledWith({ preventScroll: true })
    expect(document.activeElement?.id).toBe('reader-stage')
    ebook.toc = []
    await nextTick()
    expect(wrapper.find('#toc-count').text()).toBe('')
    expect(wrapper.find('#toc-count').attributes('aria-label')).toBe('目录为空')
    expect(wrapper.find('#toc-status').text()).toBe('目录为空')
    expect(wrapper.find('#toc').text()).toBe('这本书没有提供目录')
    ebook.record = null
    await nextTick()
    expect(wrapper.find('#toc').text()).toBe('')
    wrapper.unmount()
  })

  test('renders the active library record author and cover in the table-of-contents sidebar', () => {
    const createObjectURL = vi.fn(() => 'blob:sidebar-cover')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
    const pinia = createPinia()
    const library = useLibraryStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    const cover = new Blob(['cover'], { type: 'image/png' })
    const active = libraryRecord('active.epub', 0.1, cover)
    active.metadata = { title: 'Parsed title', author: 'Parsed author' }
    library.books = [active]
    ebook.record = { id: active.id, name: active.name, format: active.format }
    ebook.title = 'Parsed title'

    const wrapper = mount(TocSidebar, { global: { plugins: [pinia] } })

    expect(wrapper.find('#sidebar-author').text()).toBe('Parsed author')
    expect(wrapper.find('#sidebar-cover').classes()).toContain('cover-placeholder')
    expect(wrapper.find('#sidebar-cover img').attributes()).toMatchObject({
      src: 'blob:sidebar-cover',
      alt: 'Parsed title封面',
    })
    wrapper.unmount()
    expect(createObjectURL).toHaveBeenCalledWith(cover)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:sidebar-cover')
  })

  test('waits for an ebook session to finish before announcing its TOC total', async () => {
    const pinia = createPinia()
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'loading'
    ebook.toc = []
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#toc-status').text()).toBe('正在读取目录')
    expect(wrapper.find('#toc-count').attributes('aria-label')).toBe('正在读取目录')
    ebook.toc = [{ label: 'Chapter one', href: '/6/2' }]
    ebook.status = 'ready'
    await nextTick()

    expect(wrapper.find('#toc-status').text()).toBe('目录共 1 项')
    expect(wrapper.find('#toc-count').attributes('aria-label')).toBe('目录共 1 项')
    wrapper.unmount()
  })

  test('reports an empty PDF outline only after the session is ready', async () => {
    const pinia = createPinia()
    const pdf = usePdfSessionStore(pinia)
    pdf.record = { id: 'pdf', name: 'manual.pdf', format: 'pdf' }
    pdf.status = 'loading'
    pdf.outline = []
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#toc-status').text()).toBe('正在读取目录')
    expect(wrapper.find('#toc-count').attributes('aria-label')).toBe('正在读取目录')
    expect(wrapper.find('#reader-stage').attributes('aria-busy')).toBe('true')
    pdf.status = 'ready'
    await nextTick()

    expect(wrapper.find('#toc-status').text()).toBe('目录为空')
    expect(wrapper.find('#toc-count').attributes('aria-label')).toBe('目录为空')
    expect(wrapper.find('#reader-stage').attributes('aria-busy')).toBeUndefined()
    wrapper.unmount()
  })

  test('renders panel classes from Pinia and closes panels through Vue controls', async () => {
    const pinia = createPinia()
    const store = useReaderStore(pinia)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    await wrapper.find('#sidebar-button').trigger('click')
    expect(store.activePanel).toBe('toc')
    expect(wrapper.find('#sidebar').classes()).toContain('open')
    expect(wrapper.find('#scrim').classes()).toContain('show')

    await wrapper.find('#settings-button').trigger('click')
    expect(store.activePanel).toBe('settings')
    expect(wrapper.find('#sidebar').classes()).not.toContain('open')
    expect(wrapper.find('#settings-panel').classes()).toContain('open')

    await wrapper.find('#close-settings').trigger('click')
    expect(store.activePanel).toBeNull()
    expect(wrapper.find('#settings-panel').classes()).not.toContain('open')
    expect(wrapper.find('#scrim').classes()).not.toContain('show')

    wrapper.unmount()
  })

  test('renders the real Pinia library projection and revokes cover URLs on updates and unmount', async () => {
    const createObjectURL = vi.fn((_: Blob) => `blob:cover-${createObjectURL.mock.calls.length}`)
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
    const pinia = createPinia()
    const library = useLibraryStore(pinia)
    library.books = [libraryRecord('first.epub', 0.42, new Blob(['cover-one'], { type: 'image/png' }))]
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#library-section').attributes('hidden')).toBeUndefined()
    expect(wrapper.find('.library-backup-actions').attributes()).toMatchObject({ role: 'group', 'aria-label': '书库备份与恢复' })
    expect(wrapper.find('#backup-status').attributes()).toMatchObject({
      role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'aria-label': '备份状态',
    })
    expect(wrapper.find('#book-grid').attributes()).toMatchObject({ role: 'list', 'aria-label': '书架' })
    expect(wrapper.findAll('.library-card')).toHaveLength(1)
    expect(wrapper.find('.library-card').attributes('role')).toBe('listitem')
    expect(wrapper.find('.card-title').text()).toBe('First title')
    expect(wrapper.find('.card-author').text()).toBe('First author')
    expect(wrapper.find('.card-meta').text()).toMatch(/EPUB.*4 B/)
    expect(wrapper.find('.card-progress span').attributes('style')).toContain('42%')
    expect(wrapper.find('.mini-cover img').attributes('src')).toBe('blob:cover-1')

    library.books = [libraryRecord('second.pdf', 0.1, new Blob(['cover-two'], { type: 'image/png' }))]
    await wrapper.vm.$nextTick()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:cover-1')
    expect(wrapper.find('.card-title').text()).toBe('Second title')

    wrapper.unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:cover-2')
  })

  test('exposes distinct book actions without opening a book when it is removed', async () => {
    const pinia = createPinia()
    const library = useLibraryStore(pinia)
    const record = libraryRecord('first.epub', 0.42)
    library.books = [record]
    const openRecord = vi.spyOn(library, 'openRecord').mockResolvedValue(undefined)
    const remove = vi.spyOn(library, 'remove').mockResolvedValue(undefined)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    const openAction = wrapper.find<HTMLButtonElement>('.library-card-open')
    expect(openAction.element.tagName).toBe('BUTTON')
    expect(openAction.attributes('type')).toBe('button')
    expect(openAction.attributes('aria-label')).toBe('继续阅读《First title》，进度 42%')
    expect(wrapper.find('.delete-book').attributes('aria-label')).toBe('从书架移除《First title》')

    await openAction.trigger('click')
    expect(openRecord).toHaveBeenCalledOnce()
    expect(openRecord).toHaveBeenCalledWith(record)

    openRecord.mockClear()
    await wrapper.find('.delete-book').trigger('click')
    expect(remove).toHaveBeenCalledOnce()
    expect(remove).toHaveBeenCalledWith(record.id)
    expect(openRecord).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  test('routes hidden file input and drop events through the library store once', async () => {
    const pinia = createPinia()
    const library = useLibraryStore(pinia)
    const openFile = vi.spyOn(library, 'openFile').mockResolvedValue(undefined as never)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const selected = new File(['selected'], 'selected.epub', { type: 'application/epub+zip' })
    const dropped = new File(['dropped'], 'dropped.pdf', { type: 'application/pdf' })
    const input = wrapper.find('#file-input')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [selected] })

    await input.trigger('change')
    await wrapper.find('#drop-zone').trigger('drop', { dataTransfer: { files: [dropped] } })

    expect(openFile).toHaveBeenCalledTimes(2)
    expect(openFile).toHaveBeenNthCalledWith(1, selected)
    expect(openFile).toHaveBeenNthCalledWith(2, dropped)
    expect(wrapper.find('#open-button').attributes('for')).toBe('file-input')
    expect(wrapper.find('#hero-open-button').attributes('for')).toBe('file-input')
    wrapper.unmount()
  })

  test('opens the file picker once and prevents default for keyboard file-open controls', async () => {
    const nativeGetElementById = document.getElementById.bind(document)
    vi.spyOn(document, 'getElementById').mockImplementation(id => {
      if (id === 'file-input') throw new Error('Global book input lookup')
      return nativeGetElementById(id)
    })
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const input = wrapper.find<HTMLInputElement>('#file-input')
    const click = vi.spyOn(input.element, 'click')

    for (const selector of ['#open-button', '#hero-open-button']) {
      for (const key of ['Enter', ' ']) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        const clicksBefore = click.mock.calls.length

        wrapper.find(selector).element.dispatchEvent(event)

        expect(event.defaultPrevented).toBe(true)
        expect(click).toHaveBeenCalledTimes(clicksBefore + 1)
        await wrapper.vm.$nextTick()
        expect(click).toHaveBeenCalledTimes(clicksBefore + 1)
      }
    }

    wrapper.unmount()
  })

  test('clears the hidden file input on click before the next selection change', async () => {
    const pinia = createPinia()
    const library = useLibraryStore(pinia)
    const openFile = vi.spyOn(library, 'openFile')
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const input = wrapper.find<HTMLInputElement>('#file-input')
    Object.defineProperty(input.element, 'value', {
      configurable: true,
      writable: true,
      value: 'C:\\fakepath\\same.epub',
    })

    await input.trigger('click')

    expect(input.element.value).toBe('')
    expect(openFile).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  test('closes the active panel from the scrim and Escape key', async () => {
    const pinia = createPinia()
    const store = useReaderStore(pinia)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    await wrapper.find('#tools-button').trigger('click')
    await wrapper.find('#scrim').trigger('click')
    expect(store.activePanel).toBeNull()

    await wrapper.find('#tools-button').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(store.activePanel).toBeNull()
    expect(wrapper.find('#tools-panel').classes()).not.toContain('open')

    wrapper.unmount()
  })

  test('moves keyboard focus into each reader panel when it opens', async () => {
    const pinia = createPinia()
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'focus-book', name: 'focus.epub', format: 'epub' }
    ebook.toc = [{ label: 'First chapter', href: '/6/2' }]
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    await wrapper.find('#sidebar-button').trigger('click')
    await nextTick()
    expect(document.activeElement).toBe(wrapper.find('#toc button').element)

    await wrapper.find('#sidebar-button').trigger('click')
    ebook.toc = []
    await nextTick()
    await wrapper.find('#sidebar-button').trigger('click')
    await nextTick()
    expect(document.activeElement?.id).toBe('sidebar')

    await wrapper.find('#settings-button').trigger('click')
    await nextTick()
    expect(document.activeElement?.id).toBe('close-settings')

    await wrapper.find('#tools-button').trigger('click')
    await nextTick()
    expect(document.activeElement?.id).toBe('search-input')

    wrapper.unmount()
  })

  test('reports each controlled panel, expanded state, and current toggle action from its header trigger', async () => {
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    const triggers = [
      { selector: '#sidebar-button', controls: 'sidebar', closedLabel: '打开目录', openLabel: '关闭目录' },
      { selector: '#tools-button', controls: 'tools-panel', closedLabel: '打开搜索与批注', openLabel: '关闭搜索与批注' },
      { selector: '#settings-button', controls: 'settings-panel', closedLabel: '打开阅读设置', openLabel: '关闭阅读设置' },
    ]

    for (const trigger of triggers) {
      expect(wrapper.find(trigger.selector).attributes('aria-controls')).toBe(trigger.controls)
      expect(wrapper.find(trigger.selector).attributes('aria-expanded')).toBe('false')
      expect(wrapper.find(trigger.selector).attributes('aria-label')).toBe(trigger.closedLabel)
    }

    for (const active of triggers) {
      await wrapper.find(active.selector).trigger('click')
      for (const trigger of triggers) {
        expect(wrapper.find(trigger.selector).attributes('aria-expanded')).toBe(
          trigger.selector === active.selector ? 'true' : 'false',
        )
        expect(wrapper.find(trigger.selector).attributes('aria-label')).toBe(
          trigger.selector === active.selector ? trigger.openLabel : trigger.closedLabel,
        )
      }
    }

    await wrapper.find('#settings-button').trigger('click')
    for (const trigger of triggers) {
      expect(wrapper.find(trigger.selector).attributes('aria-expanded')).toBe('false')
      expect(wrapper.find(trigger.selector).attributes('aria-label')).toBe(trigger.closedLabel)
    }

    wrapper.unmount()
  })

  test('names each panel close action after the panel it dismisses', () => {
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#close-tools').attributes('aria-label')).toBe('关闭搜索与批注')
    expect(wrapper.find('#close-settings').attributes('aria-label')).toBe('关闭阅读设置')

    wrapper.unmount()
  })

  test('keeps Tab focus inside the active reader panel', async () => {
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    await wrapper.find('#tools-button').trigger('click')
    await nextTick()
    const first = wrapper.find<HTMLButtonElement>('#close-tools').element
    const last = wrapper.find<HTMLButtonElement>('#export-annotations-json').element
    const disabledBoundary = document.createElement('button')
    disabledBoundary.disabled = true
    disabledBoundary.tabIndex = 0
    wrapper.find('#tools-panel').element.append(disabledBoundary)

    last.focus()
    expect(document.activeElement).toBe(last)
    const forwardTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    window.dispatchEvent(forwardTab)
    expect(forwardTab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(first)

    const backwardTab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(backwardTab)
    expect(backwardTab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(last)

    wrapper.find<HTMLButtonElement>('#home-button').element.focus()
    const escapedFocusTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    window.dispatchEvent(escapedFocusTab)
    expect(escapedFocusTab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(first)

    wrapper.unmount()
  })

  test('leaves modified Tab shortcuts unhandled while a reader panel is open', async () => {
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    await wrapper.find('#tools-button').trigger('click')
    await nextTick()
    const propagated = vi.fn()
    window.addEventListener('keydown', propagated)

    const modifiedTab = new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(modifiedTab)

    expect(modifiedTab.defaultPrevented).toBe(false)
    expect(propagated).toHaveBeenCalledWith(modifiedTab)
    window.removeEventListener('keydown', propagated)
    wrapper.unmount()
  })

  test('reports the selected reading flow and theme to assistive technologies', async () => {
    localStorage.setItem('quiet-reader-settings', JSON.stringify({ theme: 'sepia', flow: 'scrolled' }))
    const pinia = createPinia()
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('.segmented').attributes()).toMatchObject({ role: 'group', 'aria-label': '阅读方式' })
    expect(wrapper.find('.theme-options').attributes()).toMatchObject({ role: 'group', 'aria-label': '页面主题' })
    expect(wrapper.find('[data-flow="paginated"]').attributes('aria-pressed')).toBe('false')
    expect(wrapper.find('[data-flow="scrolled"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-theme="paper"]').attributes()).toMatchObject({ 'aria-label': '纸张主题', 'aria-pressed': 'false' })
    expect(wrapper.find('[data-theme="light"]').attributes()).toMatchObject({ 'aria-label': '明亮主题', 'aria-pressed': 'false' })
    expect(wrapper.find('[data-theme="sepia"]').attributes()).toMatchObject({ 'aria-label': '暖黄主题', 'aria-pressed': 'true' })
    expect(wrapper.find('[data-theme="dark"]').attributes()).toMatchObject({ 'aria-label': '深色主题', 'aria-pressed': 'false' })

    await wrapper.find('[data-flow="paginated"]').trigger('click')
    await wrapper.find('[data-theme="dark"]').trigger('click')

    expect(wrapper.find('[data-flow="paginated"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('[data-flow="scrolled"]').attributes('aria-pressed')).toBe('false')
    expect(wrapper.find('[data-theme="sepia"]').attributes('aria-pressed')).toBe('false')
    expect(wrapper.find('[data-theme="dark"]').attributes('aria-pressed')).toBe('true')

    wrapper.unmount()
  })

  test('binds settings controls to Pinia state and Vue events', async () => {
    localStorage.setItem('quiet-reader-settings', JSON.stringify({
      theme: 'sepia',
      flow: 'scrolled',
      font: 'system',
      fontSize: 24,
      lineHeight: 1.9,
      pageWidth: 880,
    }))
    const pinia = createPinia()
    const store = useSettingsStore(pinia)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('[data-theme="sepia"]').classes()).toContain('active')
    expect(wrapper.find('[data-flow="scrolled"]').classes()).toContain('active')
    expect((wrapper.find('#font-select').element as HTMLSelectElement).value).toBe('system')
    expect((wrapper.find('#font-size').element as HTMLInputElement).value).toBe('24')
    expect(wrapper.find('#line-height-value').text()).toBe('1.90')
    expect(wrapper.find('#page-width-value').text()).toBe('880')
    expect(wrapper.find('#font-size').attributes('aria-valuetext')).toBe('24 像素')
    expect(wrapper.find('#line-height').attributes('aria-valuetext')).toBe('1.90 倍')
    expect(wrapper.find('#page-width').attributes('aria-valuetext')).toBe('880 像素')
    for (const id of ['#font-size-value', '#line-height-value', '#page-width-value']) {
      expect(wrapper.find(id).attributes('aria-hidden')).toBe('true')
    }

    await wrapper.find('[data-theme="dark"]').trigger('click')
    await wrapper.find('[data-flow="paginated"]').trigger('click')
    expect(store.theme).toBe('dark')
    expect(store.flow).toBe('paginated')
    expect(wrapper.find('[data-theme="dark"]').classes()).toContain('active')
    expect(wrapper.find('[data-flow="paginated"]').classes()).toContain('active')

    wrapper.unmount()
  })

  test('persists the collapsed header state through the settings store', async () => {
    const pinia = createPinia()
    const store = useSettingsStore(pinia)
    const reader = useReaderStore(pinia)
    const ebook = useEbookSessionStore(pinia)
    ebook.record = { id: 'book', name: 'book.epub', format: 'epub' }
    ebook.status = 'ready'
    reader.applyEbookSessionSnapshot(ebookSnapshot({ status: 'ready' }))
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })

    expect(wrapper.find('#header-toggle').attributes()).toMatchObject({
      'aria-controls': 'app-header', 'aria-expanded': 'true', 'aria-label': '收起顶部栏',
    })
    expect(wrapper.find('#app-header').attributes()).not.toHaveProperty('inert')
    expect(wrapper.find('#app-header').attributes()).not.toHaveProperty('aria-hidden')
    await wrapper.find('#header-toggle').trigger('click')

    expect(store.headerCollapsed).toBe(true)
    expect(wrapper.find('#header-toggle').attributes()).toMatchObject({
      'aria-controls': 'app-header', 'aria-expanded': 'false', 'aria-label': '展开顶部栏',
    })
    expect(wrapper.find('#app-header').attributes('inert')).toBeDefined()
    expect(wrapper.find('#app-header').attributes('aria-hidden')).toBe('true')
    expect(JSON.parse(localStorage.getItem('quiet-reader-settings') || '{}')).toMatchObject({ headerCollapsed: true })

    ebook.record = null
    reader.applyReaderState({ isReading: false })
    await nextTick()
    expect(wrapper.find('#app-header').attributes()).not.toHaveProperty('inert')
    expect(wrapper.find('#app-header').attributes()).not.toHaveProperty('aria-hidden')

    wrapper.unmount()
  })

  test('shows a persistent migration recovery view with safe actions', async () => {
    const pinia = createPinia()
    const store = useMigrationStore(pinia)
    const wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia] } })
    expect(wrapper.vm.getPdfHost()?.viewport).toBe(wrapper.get('#pdf-viewport').element)
    expect(wrapper.vm.getPdfHost()?.pages).toBe(wrapper.get('#pdf-pages').element)
    store.fail({
      code: 'missing-store',
      message: '数据库缺少 meta 对象仓库',
      diagnostic: {
        databaseExists: true,
        databaseVersion: 2,
        stores: ['books'],
        schemaVersion: null,
        bookCount: 1,
        settingsKey: 'quiet-reader-settings',
        settingsKeys: ['aiApiKey'],
        settingsWarnings: [],
      },
    })

    await nextTick()
    expect(wrapper.vm.getPdfHost()).toBeNull()
    expect(wrapper.find('#migration-error-view').isVisible()).toBe(true)
    expect(wrapper.find('#migration-export-diagnostic').exists()).toBe(true)
    expect(wrapper.find('#migration-restore-backup').exists()).toBe(true)
    expect(wrapper.find('#migration-return-library').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('secret')
    expect(wrapper.find('#welcome-view').exists()).toBe(false)
    wrapper.unmount()
  })
})

function libraryRecord(name: string, fraction: number, cover?: Blob): BookRecord {
  const format = name.endsWith('.pdf') ? 'pdf' : 'epub'
  const first = name.startsWith('first')
  return {
    id: `id-${name}`,
    name,
    type: format === 'pdf' ? 'application/pdf' : 'application/epub+zip',
    size: 4,
    lastModified: 1,
    format,
    blob: new Blob(['book']),
    openedAt: 10,
    metadata: { title: first ? 'First title' : 'Second title', author: first ? 'First author' : 'Second author' },
    cover,
    progress: format === 'pdf'
      ? { kind: 'pdf', page: 2, fraction }
      : { kind: 'ebook', cfi: '/6/2', fraction },
  }
}

function ebookSnapshot(overrides: Partial<EbookSessionSnapshot> = {}): EbookSessionSnapshot {
  return {
    status: 'idle',
    title: 'Untitled',
    toc: [],
    chapter: '开始',
    progress: 0,
    flow: 'paginated',
    error: null,
    generation: 1,
    ...overrides,
  }
}

function pdfSnapshot(overrides: Partial<PdfSessionSnapshot> = {}): PdfSessionSnapshot {
  return {
    status: 'idle',
    title: 'Untitled PDF',
    outline: [],
    page: 1,
    pageCount: 1,
    zoom: 1,
    progress: 0,
    error: null,
    generation: 1,
    ...overrides,
  }
}

function ebookError(code: EbookSessionError['code'], diagnostic: string): EbookSessionError {
  const presentation = {
    format: {
      title: '不支持这个文件',
      detail: '请确认文件格式为 EPUB、MOBI 或 AZW3 后重试。',
    },
    parse: {
      title: '无法解析这本书',
      detail: '文件内容无法解析。请确认文件完整后重试。',
    },
    restore: {
      title: '无法恢复阅读位置',
      detail: '已保留这本书，请重新打开后从开头继续阅读。',
    },
    render: {
      title: '无法显示这本书',
      detail: '阅读视图无法建立。请重新打开书籍后重试。',
    },
  }[code]
  return { code, ...presentation, diagnostic }
}

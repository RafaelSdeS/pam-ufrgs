import { describe, it, expect, vi, afterEach } from 'vitest'
import { escapeHtml, printHtml } from './print.js'
import { snackbar } from '../composables/useSnackbar.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('escapeHtml', () => {
  it('escapes everything that could become a tag or leave an attribute', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;')
  })

  it('accepts numbers and missing values', () => {
    expect([0, null, undefined].map(escapeHtml)).toEqual(['0', '', ''])
  })
})

describe('printHtml', () => {
  it('writes the document, with its accents composed, and only then prints', () => {
    vi.useFakeTimers()
    const page = { document: { write: vi.fn(), close: vi.fn() }, focus: vi.fn(), print: vi.fn() }
    vi.stubGlobal('window', { open: () => page })
    printHtml('<p>Cálculo</p>'.normalize('NFD'))
    expect(page.document.write).toHaveBeenCalledWith('<p>Cálculo</p>'.normalize('NFC'))
    expect(page.print).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(page.print).toHaveBeenCalledOnce()
  })

  it('says so when the browser blocks the window', () => {
    vi.stubGlobal('window', { open: () => null })
    printHtml('<p></p>')
    expect(snackbar).toMatchObject({ show: true, color: 'warning' })
    expect(snackbar.text).toContain('pop-ups')
  })
})

// Pega erros de template que o build não acusa: renderiza as telas de verdade (com o Vuetify, no
// servidor) e falha em qualquer aviso do Vue, como componente não importado ou prop faltando.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createSSRApp, h } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'

const store = new Map()
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size }
}
const { dataService } = await import('../services/dataService.js')
const { curriculumService } = await import('../services/curriculumService.js')
const { sectionToItems } = await import('../utils/schedule.js')
const { buildScheduleHtml } = await import('../utils/schedulePdf.js')
const { buildPlanHtml } = await import('../utils/planPdf.js')
const { default: ScheduleCalendar } = await import('../components/ScheduleCalendar.vue')
const pages = import.meta.glob('./*.vue', { import: 'default' })
const sources = import.meta.glob('../**/*.vue', { query: '?raw', import: 'default' })

let warn
beforeEach(() => {
  store.clear()
  curriculumService.setSelectedCourse('ECP')
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => warn.mockRestore())

async function render(component, props = {}) {
  const app = createSSRApp({ render: () => h(components.VApp, () => h(component, props)) })
  app.use(createVuetify({ components, directives, ssr: true }))
  const html = await renderToString(app)
  expect(warn.mock.calls.map(args => args[0])).toEqual([])
  return html
}

function sampleItems() {
  const find = (code, section) => dataService.getTurmas().find(t => t.course_code === code && (!section || t.section_code === section))
  return [
    ...sectionToItems(find('INF01202'), { isElective: false }),
    ...sectionToItems(find('MAT02050', 'A1'), { isElective: true })
  ]
}

// Diálogos fechados não são renderizados, então a checagem de variáveis é feita no código
// compilado: no <script setup>, o que o template usa e o script não define vira _ctx.nome.
describe('templates', () => {
  it.each(Object.keys(sources))('%s only uses variables that exist', async (path) => {
    const { descriptor } = parse(await sources[path](), { filename: path })
    const { content } = compileScript(descriptor, { id: path, inlineTemplate: true })
    expect([...new Set(content.match(/_ctx\.\w+/g))]).toEqual([])
  })
})

describe('pages', () => {
  it.each(Object.keys(pages))('%s renders without Vue warnings', async (path) => {
    dataService.saveSavedSchedules([{ id: 1, name: 'Minha grade', createdAt: '2026-08-01T12:00:00Z', items: sampleItems() }])
    await render(await pages[path]())
  })

  it('lists a saved schedule with its Saturday class', async () => {
    dataService.saveSavedSchedules([{ id: 1, name: 'Minha grade', createdAt: '2026-08-01T12:00:00Z', items: sampleItems() }])
    const html = await render(await pages['./SavedSchedules.vue']())
    expect(html).toContain('Minha grade')
    expect(html).toContain('Sábado')
  })
})

describe('ScheduleCalendar', () => {
  it.each([
    ['grid', { viewMode: 'grid', fixedSections: {} }],
    ['timeline', { viewMode: 'timeline', day: 6, fixedSections: { MAT02050: 'A1' } }],
    ['compact', { compact: true }],
    ['empty', { viewMode: 'timeline', items: [] }]
  ])('%s', async (_, props) => {
    const html = await render(ScheduleCalendar, { items: sampleItems(), ...props })
    if (!props.items) expect(html).toContain('PROBABILIDADE E ESTATÍSTICA')
  })
})

describe('buildScheduleHtml', () => {
  it('has the Saturday column, the elective mark and one summary row per section', () => {
    const html = buildScheduleHtml(sampleItems())
    expect(html).toContain('<div class="day-header-col">Sábado</div>')
    expect(html).toContain('elective-hatched"')
    expect(html.match(/<tr>\s*<td>/g)).toHaveLength(2)
    expect(html).not.toMatch(/undefined|NaN/)
  })

  it('escapes text that comes from the turmas', () => {
    const [item] = sampleItems()
    const html = buildScheduleHtml([{ ...item, course_name: '<img src=x>', professor_name: '<b>' }])
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>')
  })
})

describe('buildPlanHtml', () => {
  it('has one block per semester, its own credit limit and the totals', () => {
    const html = buildPlanHtml({
      name: '<b>Plano</b>', courseCode: 'ECP', creditLimit: 24, semesterCreditLimits: { 1: 16 },
      semesters: [['INF01202', 'ELETIVA-4'], ['MAT01353']]
    })
    expect(html.match(/semester-block">/g)).toHaveLength(2)
    expect(html).toContain('10/24 cr')
    expect(html).toContain('6/16 cr')
    expect(html).toContain('</strong> 12 cr')
    expect(html).toContain('&lt;b&gt;Plano')
    expect(html).toContain('2º Semestre')
    expect(html).not.toMatch(/undefined|NaN/)
  })

  it('names the semesters by date when the plan has a start', () => {
    const html = buildPlanHtml({ courseCode: 'ECP', creditLimit: 24, startSemester: '2026/2', semesters: [['INF01202'], ['MAT01353']] })
    expect(html).toContain('>2027/1</div>')
    expect(html).toContain('(até o fim de 2027/1)')
  })
})

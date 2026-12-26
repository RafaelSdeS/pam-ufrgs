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
const { buildShareHash } = await import('../utils/shareLink.js')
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

describe('SharedSchedule', () => {
  const renderLink = async (link) => render(await pages['./SharedSchedule.vue'](), { link })

  it('rebuilds the schedule from the link, and says what is missing', async () => {
    const hash = buildShareHash('ECP', dataService.getCurrentSemester(), [...sampleItems(), { course_code: 'INF01203', section_code: 'ZZ' }])
    const html = await renderLink(hash)
    expect(html).toContain('INF01202 - ALGORÍTMOS E PROGRAMAÇÃO') // no servidor aparece só a segunda-feira
    expect(html).toContain('ESTRUTURAS DE DADOS (turma ZZ)')
    expect(html).toContain('Salvar nas minhas grades')
  })

  it('explains an invalid link and one from a past semester', async () => {
    expect(await renderLink('#/grade/lixo')).toContain('não é válido')
    expect(await renderLink('#/grade/ECP/2020-1/INF01202.A')).toContain('de 2020/1, não estão no app')
  })
})

describe('Landing', () => {
  it.each([['CIC', 'TCC'], ['ECP', 'ENG10001'], ['ELE', 'Estágio']])('shows a real schedule and the whole course, semester by semester (%s)', async (course, label) => {
    curriculumService.setSelectedCourse(course)
    const html = await render(await pages['./Landing.vue']())
    // Toda disciplina do exemplo tem nome curto; sem ele, apareceria o código.
    const names = [...html.matchAll(/<strong[^>]*>([^<]*)<\/strong><span[^>]*>\d\d:\d\d</g)].map(m => m[1])
    expect(names).toContain('Cálculo II')
    expect(names.filter(name => /\d{5}/.test(name))).toEqual([])
    expect(html).toContain(label)
    expect(html.includes('está em teste')).toBe(course === 'ELE')
    expect(html).toContain('Cloudflare e Groq')
  })
})

describe('GenerateSchedules', () => {
  const renderWith = async (...codes) => {
    dataService.saveDesiredCourses(codes.map(code => dataService.getCourseByCode(code)))
    return (await render(await pages['./GenerateSchedules.vue']())).replace(/<!--.*?-->/g, '')
  }

  it('counts the schedules of the chosen courses, and says where the classes are', async () => {
    const html = await renderWith('INF01202', 'ENG10001')
    expect(html).toMatch(/Ver (as melhores grades|\d+ grades)/)
    expect(html).toMatch(/Vale: [a-z]{3}/)
    expect(html).toMatch(/Centro: [a-z]{3}/)
  })

  it('says what is in the way before the student leaves the page', async () => {
    dataService.saveRestrictions(['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].map(dia =>
      ({ dia, horario_inicio: '07:00', horario_fim: '23:00' }))) // bloqueio antigo, sem tipo e com os nomes em português
    const html = await renderWith('INF01202')
    expect(html).toContain('6 horários bloqueados')
    expect(html).toContain('Não dá para montar a grade')
  })
})

describe('entry semester (CIC)', () => {
  beforeEach(() => curriculumService.setSelectedCourse('CIC'))
  const question = 'Quando você entrou no curso?'

  it.each(['./Home.vue', './GraduationPlan.vue'])('%s asks for it until the student answers, and never in ECP', async (path) => {
    expect(await render(await pages[path]())).toContain(question)
    dataService.saveEntrySemester('2022/2')
    expect(await render(await pages[path]())).not.toContain(question)
    curriculumService.setSelectedCourse('ECP')
    expect(await render(await pages[path]())).not.toContain(question)
  })

  it('takes the credits of the waived courses out of what is left to do', async () => {
    expect(await render(await pages['./Home.vue']())).toContain('0 de 166 créditos')
    dataService.saveEntrySemester('2022/2')
    expect(await render(await pages['./Home.vue']())).toContain('0 de 132 créditos')
  })
})

describe('Home', () => {
  const renderHome = async () => render(await pages['./Home.vue']())
  const saveMine = extra => dataService.saveSavedSchedules([{ id: 1, items: sampleItems(), semester: dataService.getCurrentSemester(), ...extra }])
  afterEach(() => vi.useRealTimers())

  it('suggests the next step, one at a time', async () => {
    expect(await renderHome()).toContain('Carregar histórico')
    dataService.saveCompletedCourses(['INF01202'])
    expect(await renderHome()).toContain('Gerar grade')
    saveMine()
    expect(await renderHome()).toContain('Ver grades salvas')
    saveMine({ isMine: true })
    expect(await renderHome()).toContain('Ver previsão')
    dataService.saveGraduationPlan([['MAT01353']])
    expect(await renderHome()).toContain('Atualizar previsão')
  })

  it('shows the classes of the day only during the semester', async () => {
    vi.useFakeTimers({ now: new Date('2026-09-05T12:00:00'), toFake: ['Date'] }) // sábado
    saveMine({ isMine: true })
    expect(await renderHome()).toMatch(/Aulas de hoje, sábado[\s\S]*PROBABILIDADE E ESTATÍSTICA/)
    dataService.saveSemesterDates({ start: '2026-08-03', end: '2026-09-04' })
    expect(await renderHome()).toContain('Fora do período de aulas')
    vi.setSystemTime(new Date('2026-09-06T12:00:00')) // domingo
    dataService.saveSemesterDates({})
    expect(await renderHome()).toContain('Nenhuma aula hoje')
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

import { describe, it, expect, vi, afterEach } from 'vitest'

// curriculumService reads localStorage at module load time (ref(localStorage.getItem(...))),
// so it must be stubbed before the dynamic import below runs (static imports are hoisted).
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
vi.stubEnv('VITE_AI_WORKER_URL', 'https://worker.test') // também lido ao carregar o módulo
const { aiAssistantService, findMentionedCourseCodes } = await import('./aiAssistantService.js')
const { dataService } = await import('./dataService.js')
const { curriculumService } = await import('./curriculumService.js')

const courses = [
  { codigo: 'ENG10001', nome: 'CIRCUITOS ELÉTRICOS I - C' },
  { codigo: 'MAT01353', nome: 'CÁLCULO E GEOMETRIA ANALÍTICA I - A' },
  { codigo: 'INF01202', nome: 'ALGORÍTMOS E PROGRAMAÇÃO - CIC' }
]

describe('findMentionedCourseCodes', () => {
  it('matches subject name even with UFRGS turno/campus suffix ("- C") stripped', () => {
    const codes = findMentionedCourseCodes('Quem são os professores de Circuitos Elétricos I?', courses)
    expect(codes.has('ENG10001')).toBe(true)
  })

  it('matches by course code', () => {
    const codes = findMentionedCourseCodes('horário da MAT01353', courses)
    expect(codes.has('MAT01353')).toBe(true)
  })

  it('is accent/case insensitive', () => {
    const codes = findMentionedCourseCodes('calculo e geometria analitica i', courses)
    expect(codes.has('MAT01353')).toBe(true)
  })

  it('does not match unrelated questions', () => {
    const codes = findMentionedCourseCodes('qual o horário de Cálculo Numérico?', courses)
    expect(codes.size).toBe(0)
  })
})

describe('findMentionedCourseCodes with the way students write', () => {
  const catalog = [
    ...courses,
    { codigo: 'ENG04077', nome: 'CIRCUITOS ELETRÔNICOS I' },
    { codigo: 'ENG10002', nome: 'CIRCUITOS ELÉTRICOS II - C' },
    { codigo: 'FIS01181', nome: 'FÍSICA I-C' },
    { codigo: 'FIS01183', nome: 'FÍSICA III-C' },
    { codigo: 'INF01043', nome: 'INTERAÇÃO HUMANO-COMPUTADOR E EXPERIÊNCIA DO USUÁRIO' },
    { codigo: 'INF01142', nome: 'SISTEMAS OPERACIONAIS I N' },
    { codigo: 'INF01203', nome: 'ESTRUTURAS DE DADOS' },
    { codigo: 'INF05029', nome: 'LINGUAGENS DE PROGRAMAÇÃO I' },
    { codigo: 'MAT01169', nome: 'CÁLCULO NUMÉRICO' },
    { codigo: 'MAT01354', nome: 'CÁLCULO E GEOMETRIA ANALÍTICA II - A' }
  ]

  it.each([
    ['quais pré-requisitos me faltam pra cursar Sistemas Operacionais I?', ['INF01142']], // exemplo do modal
    ['quem dá SO?', ['INF01142']],
    ['horário de so 1', ['INF01142']],
    ['só falta uma disciplina?', []],
    ['horario de ed', ['INF01203']],
    ['tem turma de IHC à noite?', ['INF01043']],
    ['estrutura de dados', ['INF01203']],
    ['linguagem de programação', ['INF05029']],
    ['sala de circutos eletricos 1', ['ENG10001']],
    ['circuitos elétricos em 2026/2', ['ENG10001', 'ENG10002']],
    ['quem dá calc 2?', ['MAT01354']],
    ['posso fazer fis1 no 3º semestre?', ['FIS01181']],
    ['quem dá cálculo numérico num semestre normal?', ['MAT01169']],
    ['alg prog tem quantos créditos?', ['INF01202']],
    ['horário da inf 01203', ['INF01203']]
  ])('%s', (question, expected) => {
    expect([...findMentionedCourseCodes(question, catalog)].sort()).toEqual(expected)
  })
})

describe('askAssistant', () => {
  const stubReply = (body, status = 200) => {
    const fetch = vi.fn(async () => new Response(body, { status }))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }
  const sentContext = fetch => JSON.parse(fetch.mock.calls[0][1].body).context
  afterEach(() => vi.unstubAllGlobals())

  // Se esta lista mudar, atualize os avisos de privacidade (Landing.vue, AiAssistantModal.vue e README.md).
  it('sends the question and nothing about the student beyond the completed, waived and desired courses', async () => {
    const fetch = stubReply('{"answer":"Oi"}')
    expect(await aiAssistantService.askAssistant('Quem dá INF01202?')).toBe('Oi')
    expect(fetch.mock.calls[0][0]).toBe('https://worker.test')
    expect(JSON.parse(fetch.mock.calls[0][1].body).question).toBe('Quem dá INF01202?')
    expect(new Set(Object.keys(sentContext(fetch)))).toEqual(new Set([
      'curso', 'disciplinas_curriculo', 'disciplinas_eletivas', 'disciplinas_elegiveis', 'turmas',
      'disciplinas_concluidas', 'disciplinas_desejadas'
    ]))
  })

  it('marks the courses waived by entry semester, without sending the semester', async () => {
    const entry = vi.spyOn(dataService, 'getEntrySemester').mockReturnValue('2025/2')
    const fetch = stubReply('{}')
    await aiAssistantService.askAssistant('e agora?')
    entry.mockRestore()
    expect(sentContext(fetch).disciplinas_curriculo.filter(c => c.dispensada).map(c => c.codigo)).toEqual(['INF01088'])
    expect(JSON.stringify(sentContext(fetch))).not.toContain('2025/2')
  })

  it('sends only the sections of the courses in the question', async () => {
    const mentioned = stubReply('{}')
    await aiAssistantService.askAssistant('Quem dá INF01202?')
    expect(new Set(sentContext(mentioned).turmas.map(t => t.codigo))).toEqual(new Set(['INF01202']))
    const none = stubReply('{}')
    await aiAssistantService.askAssistant('e agora?')
    expect(sentContext(none).turmas).toBe(undefined)
  })

  it('sends only the electives with sections or in the question, to fit the limit of the model', async () => {
    const offered = new Set(dataService.getOfferedTurmas('CIC').map(t => t.course_code))
    const sentElectives = async question => {
      const fetch = stubReply('{}')
      await aiAssistantService.askAssistant(question)
      return sentContext(fetch).disciplinas_eletivas.map(c => c.codigo)
    }
    const electives = await sentElectives('e agora?')
    expect(electives.length).toBeGreaterThan(0)
    expect(electives.filter(code => !offered.has(code))).toEqual([])
    expect(await sentElectives('Libras vale a pena?')).toEqual(expect.arrayContaining(['EDU03071']))
  })

  it('knows the sections of a course that does not count as elective', async () => {
    const fetch = stubReply('{}')
    await aiAssistantService.askAssistant('Quem dá Concepção de Circuitos Integrados II?')
    expect(sentContext(fetch).turmas.map(t => t.codigo)).toContain('INF01194')
  })

  it('knows the courses that can replace a mandatory one, and when they are open', async () => {
    curriculumService.setSelectedCourse('ELE')
    const completed = vi.spyOn(dataService, 'getCompletedCourses').mockReturnValue(curriculumService.getCurriculumSubjects('ELE').filter(s => s.semester < 6).map(s => s.code))
    const fetch = stubReply('{}')
    await aiAssistantService.askAssistant('Posso fazer Gestão Ambiental?')
    completed.mockRestore()
    curriculumService.setSelectedCourse('CIC')
    const context = sentContext(fetch)
    expect(context.curso).toBe('ELE (Engenharia Elétrica)')
    expect(context.disciplinas_curriculo.find(c => c.codigo === 'BIO11010').equivalentes.map(c => c.codigo)).toEqual(['ENG03010', 'ENG09028'])
    expect(context.disciplinas_elegiveis).toContain('ENG09028')
    expect(context.turmas.map(t => t.codigo)).toContain('ENG09028')
  })

  it('tells a rate limit, with the time to wait, from any other failure', async () => {
    stubReply('{"error":"Limite","retryAfterSeconds":7}', 429)
    await expect(aiAssistantService.askAssistant('oi')).rejects.toMatchObject({ message: 'Limite', isRateLimit: true, retryAfterSeconds: 7 })
    stubReply('{}', 429)
    await expect(aiAssistantService.askAssistant('oi')).rejects.toMatchObject({ retryAfterSeconds: 20 })
    stubReply('<html>erro</html>', 502)
    await expect(aiAssistantService.askAssistant('oi')).rejects.toThrow('Falha ao consultar o assistente de IA.')
  })
})

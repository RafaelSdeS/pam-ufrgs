import { describe, it, expect } from 'vitest'

// curriculumService reads localStorage at module load time (ref(localStorage.getItem(...))),
// so it must be stubbed before the dynamic import below runs (static imports are hoisted).
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
const { findMentionedCourseCodes } = await import('./aiAssistantService.js')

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

import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseProfessors, parseSchedules, parseTurmasHtml } from './turmasHtmlParser.js'

describe('parseSchedules', () => {
  it('splits classes glued together and drops the credit count glued to the room', () => {
    expect(parseSchedules('Terça 10:30-12:10 2Sala 101 - Campus: ValeQuinta 8:30-10:10 2SALA DE AULA 7 - Campus: Vale')).toEqual([
      { day_of_week: 'Terça-feira', start_time: '10:30:00', end_time: '12:10:00', room: 'Sala 101 - Campus: Vale' },
      { day_of_week: 'Quinta-feira', start_time: '08:30:00', end_time: '10:10:00', room: 'SALA DE AULA 7 - Campus: Vale' }
    ])
  })

  it('accepts separators, long day names and days that lost their accent', () => {
    expect(parseSchedules('Tera 13:30 às 15:10 4; Sbado 8:30-11:50 (Lab 2); Sexta-feira das 18:30 a 20:10').map(s => [s.day_of_week, s.room]))
      .toEqual([['Terça-feira', ''], ['Sábado', 'Lab 2'], ['Sexta-feira', '']])
  })

  it('is empty without a schedule', () => {
    expect(parseSchedules('')).toEqual([])
  })
})

describe('parseProfessors', () => {
  it('keeps only the names of who teaches', () => {
    expect(parseProfessors("ANA D'ÁVILA - Ministrante de 10/08/2026 a 19/12/2026 - Responsável pelo conceitoJOSÉ LIMA - Ministrante"))
      .toEqual(["ANA D'ÁVILA", 'JOSÉ LIMA'])
  })

  it('falls back to the regente, the responsible professor or the raw text', () => {
    expect(parseProfessors('MARIA SILVA - Regente')).toEqual(['MARIA SILVA'])
    expect(parseProfessors('MARIA SILVA - Responsável pelo conceito')).toEqual(['MARIA SILVA'])
    expect(parseProfessors('MARIA SILVA')).toEqual(['MARIA SILVA'])
    expect(parseProfessors('PROFESSOR 2 - Ministrante')).toEqual(['PROFESSOR 2'])
    expect(parseProfessors('')).toEqual([])
    expect(parseProfessors('Professor não definido.')).toEqual([])
  })
})

// Os mesmos casos de test_parser_portal.py. O Node não tem DOMParser: aqui a "página" já é a lista
// das linhas da tabela, cada uma com os textos das células.
describe('parseTurmasHtml', () => {
  const cell = data => ({ nodeType: 1, childNodes: [{ nodeType: 3, data }] })
  const parse = (rows) => {
    vi.stubGlobal('Node', { TEXT_NODE: 3 })
    vi.stubGlobal('DOMParser', class {
      parseFromString() {
        const table = { querySelectorAll: () => rows.map(cells => ({ querySelectorAll: () => cells.map(cell) })) }
        return { querySelector: () => rows.length > 0 ? table : null }
      }
    })
    return parseTurmasHtml('', '2027/1')
  }
  afterEach(() => vi.unstubAllGlobals())

  it('reads the sections, the ones without a course name being of the course above', () => {
    const turmas = parse([
      ['Atividades de Ensino', 'Créditos', 'Turma', 'Vagas', '', '', '', '', 'Horários', 'Professores'],
      ['(INF01203) ESTRUTURAS DE DADOS - CIC', '4', 'A', '30', '', '', '', '',
        'Terça 10:30-12:10 2Sala 101 - Campus: Vale Observação: Somente EAD;', 'ANA LIMA - Ministrante'],
      ['', '', 'B', '-', '', '', '', '', '', ''],
      ['linha de rodapé']
    ])
    expect(turmas).toHaveLength(2)
    expect(turmas[0]).toMatchObject({
      course_code: 'INF01203', course_name: 'ESTRUTURAS DE DADOS', section_code: 'A', semester: '2027/1', capacity: 30,
      observacao: 'Somente EAD', professor_name: 'ANA LIMA', ministrantes: ['ANA LIMA'],
      schedules: [{ day_of_week: 'Terça-feira', start_time: '10:30:00', end_time: '12:10:00', room: 'Sala 101 - Campus: Vale' }]
    })
    expect(turmas[1]).toMatchObject({
      course_code: 'INF01203', section_code: 'B', capacity: 10, observacao: '',
      professor_name: 'Professor não definido', ministrantes: [], schedules: []
    })
  })

  it('is empty for a page without a table, such as the login one', () => {
    expect(parse([])).toEqual([])
  })
})

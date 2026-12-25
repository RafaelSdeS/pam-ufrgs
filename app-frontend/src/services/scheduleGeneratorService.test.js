import { describe, it, expect } from 'vitest'
import { scheduleGeneratorService as sgs } from './scheduleGeneratorService.js'

function sched(day, start, end, room = 'A1') {
  return { day_of_week: day, start_time: start, end_time: end, room }
}

function section(course_code, section_code, schedules, extra = {}) {
  return { course_code, section_code, schedules, professor_name: '', ministrantes: [], ...extra }
}

describe('schedulesConflict', () => {
  it('detects overlap on the same day', () => {
    const a = sched('Segunda-feira', '10:00', '12:00')
    const b = sched('Segunda-feira', '11:00', '13:00')
    expect(sgs.schedulesConflict(a, b)).toBe(true)
  })

  it('does not conflict on different days', () => {
    const a = sched('Segunda-feira', '10:00', '12:00')
    const b = sched('Terça-feira', '10:00', '12:00')
    expect(sgs.schedulesConflict(a, b)).toBe(false)
  })

  it('treats back-to-back slots (end == start) as non-conflicting', () => {
    const a = sched('Segunda-feira', '10:00', '12:00')
    const b = sched('Segunda-feira', '12:00', '14:00')
    expect(sgs.schedulesConflict(a, b)).toBe(false)
  })
})

describe('sectionViolatesHardBlock', () => {
  it('flags a section overlapping a hard block', () => {
    const s = section('INF01202', 'A', [sched('Segunda-feira', '10:00', '12:00')])
    const hardBlocks = [{ day_of_week: 'Segunda-feira', start_time: '11:00', end_time: '13:00' }]
    expect(sgs.sectionViolatesHardBlock(s, hardBlocks)).toBe(true)
  })

  it('allows a section outside all hard blocks', () => {
    const s = section('INF01202', 'A', [sched('Segunda-feira', '10:00', '12:00')])
    const hardBlocks = [{ day_of_week: 'Terça-feira', start_time: '11:00', end_time: '13:00' }]
    expect(sgs.sectionViolatesHardBlock(s, hardBlocks)).toBe(false)
  })
})

describe('generateRankedSchedules', () => {
  const courseA = { code: 'INF01202', name: 'Algoritmos' }
  const courseB = { code: 'MAT01353', name: 'Cálculo I' }

  it('returns [] when no courses are selected', () => {
    expect(sgs.generateRankedSchedules({ selectedCourses: [], turmas: [] })).toEqual([])
  })

  it('returns [] when a selected course has no offered sections', () => {
    const turmas = [section('MAT01353', 'A', [sched('Segunda-feira', '10:00', '12:00')])]
    const result = sgs.generateRankedSchedules({ selectedCourses: [{ course: courseA }, { course: courseB }], turmas })
    expect(result).toEqual([])
  })

  it('combines non-conflicting sections from different courses', () => {
    const turmas = [
      section('INF01202', 'A', [sched('Segunda-feira', '08:00', '10:00')]),
      section('MAT01353', 'B', [sched('Terça-feira', '08:00', '10:00')])
    ]
    const result = sgs.generateRankedSchedules({ selectedCourses: [{ course: courseA }, { course: courseB }], turmas })
    expect(result).toHaveLength(1)
    expect(result[0].schedule.map(s => s.course_code).sort()).toEqual(['INF01202', 'MAT01353'])
  })

  it('excludes combinations whose only sections conflict with each other', () => {
    const turmas = [
      section('INF01202', 'A', [sched('Segunda-feira', '08:00', '10:00')]),
      section('MAT01353', 'B', [sched('Segunda-feira', '09:00', '11:00')])
    ]
    const result = sgs.generateRankedSchedules({ selectedCourses: [{ course: courseA }, { course: courseB }], turmas })
    expect(result).toEqual([])
  })

  it('drops sections that fall inside a hard_block restriction', () => {
    const turmas = [section('INF01202', 'A', [sched('Segunda-feira', '08:00', '10:00')])]
    const restrictions = [{ restriction_type: 'hard_block', day_of_week: 'Segunda-feira', start_time: '07:00', end_time: '11:00' }]
    const result = sgs.generateRankedSchedules({ selectedCourses: [{ course: courseA }], turmas, restrictions })
    expect(result).toEqual([])
  })

  it('penalizes a same-day campus switch, ranking the same-campus combo higher', () => {
    const turmas = [
      section('INF01202', 'A1', [sched('Segunda-feira', '08:00', '10:00', 'Sala 1 - Campus: Vale')]),
      section('INF01202', 'A2', [sched('Segunda-feira', '08:00', '10:00', 'Sala 2 - Campus: Centro')]),
      section('MAT01353', 'B', [sched('Segunda-feira', '10:00', '12:00', 'Sala 3 - Campus: Vale')])
    ]
    const result = sgs.generateRankedSchedules({ selectedCourses: [{ course: courseA }, { course: courseB }], turmas })
    expect(result).toHaveLength(2)
    expect(result[0].schedule.some(s => s.section_code === 'A1')).toBe(true)
    expect(result[0].score).toBeGreaterThan(result[1].score)
  })

  it('ranks sections by the saved professor preferences, in preference order', () => {
    const slot = [sched('Segunda-feira', '08:00', '10:00')]
    const turmas = [
      section('INF01202', 'A', slot, { ministrantes: ['Ana Lima'], professor_name: 'Ana Lima' }),
      section('INF01202', 'B', slot, { ministrantes: ['Bruno Reis'], professor_name: 'Bruno Reis' }),
      section('INF01202', 'C', slot, { ministrantes: ['Caio Sá', 'Davi Luz'], professor_name: 'Caio Sá e Davi Luz' })
    ]
    const pref = (preferred_professor, preference_order, course_id = 'INF01202') =>
      ({ restriction_type: 'professor_preference', course_id, preferred_professor, preference_order })
    const order = restrictions => sgs
      .generateRankedSchedules({ selectedCourses: [courseA], turmas, restrictions })
      .map(option => option.schedule[0].section_code)

    expect(order([pref('Bruno Reis', 2), pref('Caio Sá e Davi Luz', 1)])).toEqual(['C', 'B', 'A'])
    expect(order([pref('davi luz', 1)])[0]).toBe('C')
    expect(order([pref('Bruno Reis', 1, 'MAT01353')])).toEqual(['A', 'B', 'C'])
  })
})

describe('preferred shift', () => {
  const turmas = [
    section('INF01202', 'A', [sched('Segunda-feira', '08:30', '10:10')]),
    section('INF01202', 'B', [sched('Segunda-feira', '18:30', '20:10')], { ministrantes: ['Ana'], professor_name: 'Ana' })
  ]
  const order = restrictions => sgs.generateRankedSchedules({ selectedCourses: [{ code: 'INF01202' }], turmas, restrictions })
    .map(option => option.schedule[0].section_code)
  const morning = { restriction_type: 'preferred_window', start_time: '07:00:00', end_time: '12:30:00' }
  const night = { restriction_type: 'preferred_window', start_time: '18:00:00', end_time: '23:59:00' }

  it('ranks the shift first without dropping the other sections', () => {
    expect(order([morning])).toEqual(['A', 'B'])
    expect(order([night])).toEqual(['B', 'A'])
  })

  it('weighs less than the first choice of professor', () => {
    const professor = { restriction_type: 'professor_preference', course_id: 'INF01202', preferred_professor: 'Ana', preference_order: 1 }
    expect(order([morning, professor])).toEqual(['B', 'A'])
  })
})

describe('generateWithOptionals', () => {
  const at = (code, day, start, end) => section(code, 'A', [sched(day, start, end)])
  const turmas = [
    at('ESS', 'Segunda-feira', '08:30', '10:10'),
    at('OP1', 'Terça-feira', '08:30', '12:10'), // sozinha, bate com OP2 e OP3
    at('OP2', 'Terça-feira', '08:30', '10:10'),
    at('OP3', 'Terça-feira', '10:30', '12:10'),
    at('OP4', 'Segunda-feira', '08:30', '10:10') // bate com a essencial
  ]
  const optional = code => ({ code, optional: true })
  const generate = (...selectedCourses) => sgs.generateWithOptionals({ selectedCourses, turmas })
    .map(o => ({ taken: o.schedule.map(s => s.course_code).sort(), skipped: o.skipped.map(c => c.code) }))

  it('fits as many optional courses as possible, whatever their order, and says which were left out', () => {
    expect(generate({ code: 'ESS' }, optional('OP1'), optional('OP2'), optional('OP3'), optional('OP4')))
      .toEqual([{ taken: ['ESS', 'OP2', 'OP3'], skipped: ['OP1', 'OP4'] }])
  })

  it('returns every way of fitting the same number of optional courses', () => {
    expect(generate({ code: 'ESS' }, optional('OP1'), optional('OP2')).map(o => o.skipped).sort()).toEqual([['OP1'], ['OP2']])
  })

  it('never drops an essential course', () => {
    expect(generate({ code: 'ESS' }, { code: 'OP4' }, optional('OP2'))).toEqual([])
    expect(generate({ code: 'SEM_TURMA' }, optional('OP2'))).toEqual([])
  })

  it('ignores an optional course without sections, and works like the plain search without optional ones', () => {
    expect(generate({ code: 'ESS' }, optional('SEM_TURMA'))).toEqual([{ taken: ['ESS'], skipped: ['SEM_TURMA'] }])
    expect(generate({ code: 'ESS' }, { code: 'OP2' })).toEqual([{ taken: ['ESS', 'OP2'], skipped: [] }])
    expect(generate(optional('OP4'))).toEqual([{ taken: ['OP4'], skipped: [] }])
    expect(generate()).toEqual([])
  })

  it('keeps a valid answer when the time budget is over', () => {
    const [option] = sgs.generateWithOptionals({ selectedCourses: [{ code: 'ESS' }, optional('OP2'), optional('OP3')], turmas, budgetMs: -1 })
    expect(option.schedule).toHaveLength(3)
  })
})

describe('findPlanB', () => {
  const s = (code, name, day, start, end) => section(code, name, [sched(day, start, end)])
  const itemsOf = (...sections) => sections.flatMap(x => x.schedules.map(sch => ({ ...sch, course_code: x.course_code, section_code: x.section_code })))
  const a1 = s('AAA', '1', 'Segunda-feira', '08:30', '10:10')
  const b1 = s('BBB', '1', 'Terça-feira', '08:30', '10:10')

  it('offers only the sections that fit the rest of the schedule and the hard blocks', () => {
    const turmas = [a1, b1, s('AAA', '2', 'Terça-feira', '09:00', '11:00'), s('AAA', '3', 'Quarta-feira', '08:30', '10:10'), s('AAA', '4', 'Quinta-feira', '08:30', '10:10')]
    const block = { restriction_type: 'hard_block', day_of_week: 'Quinta-feira', start_time: '08:00', end_time: '12:00' }
    const items = itemsOf(a1, b1)
    const { swaps, rearranged } = sgs.findPlanB(items, items[0], turmas, [block])
    expect(swaps.map(t => t.section_code)).toEqual(['3'])
    expect(rearranged).toBe(null)
  })

  it('rearranges the other courses when no direct swap fits, never using the section that is full', () => {
    const a2 = s('AAA', '2', 'Terça-feira', '08:30', '10:10') // só cabe se BBB mudar
    const b2 = s('BBB', '2', 'Quarta-feira', '08:30', '10:10')
    const items = itemsOf(a1, b1)
    const { swaps, rearranged } = sgs.findPlanB(items, items[0], [a1, b1, a2, b2])
    expect(swaps).toEqual([])
    expect(rearranged.map(t => `${t.course_code}${t.section_code}`).sort()).toEqual(['AAA2', 'BBB2'])
  })

  it('says when there is no plan B', () => {
    const items = itemsOf(a1, b1)
    expect(sgs.findPlanB(items, items[0], [a1, b1])).toEqual({ swaps: [], rearranged: null })
  })
})

describe('diagnoseConflicts', () => {
  it('reports when no course is selected', () => {
    const { reasons } = sgs.diagnoseConflicts([], [])
    expect(reasons[0]).toMatch(/Nenhuma disciplina/)
  })

  it('reports when a course has no turmas at all', () => {
    const { reasons, unavailableReasons, restrictedReasons, conflictReasons } = sgs.diagnoseConflicts([{ code: 'INF01202', name: 'Algoritmos' }], [])
    expect(reasons[0]).toMatch(/não possui turmas/)
    // Falta de oferta não é um conflito real - não deve entrar no balde de conflitos.
    expect(unavailableReasons).toHaveLength(1)
    expect(restrictedReasons).toHaveLength(0)
    expect(conflictReasons).toHaveLength(0)
  })

  it('reports when a course only has a turma registered for the other curriculum', () => {
    const { unavailableReasons, restrictedReasons, conflictReasons } = sgs.diagnoseConflicts(
      [{ code: 'INF01092', name: 'Aprendizado Profundo' }],
      [],
      [],
      new Set(['INF01092'])
    )
    expect(restrictedReasons).toHaveLength(1)
    expect(restrictedReasons[0]).toMatch(/outro currículo/)
    expect(unavailableReasons).toHaveLength(0)
    expect(conflictReasons).toHaveLength(0)
  })

  it('reports a direct conflict between two courses whose only sections overlap', () => {
    const turmas = [
      section('INF01202', 'A', [sched('Segunda-feira', '08:00', '10:00')]),
      section('MAT01353', 'B', [sched('Segunda-feira', '09:00', '11:00')])
    ]
    const { reasons, unavailableReasons, conflictReasons } = sgs.diagnoseConflicts(
      [{ code: 'INF01202', name: 'Algoritmos' }, { code: 'MAT01353', name: 'Cálculo I' }],
      turmas
    )
    expect(reasons.some(r => r.includes('Coincidência direta'))).toBe(true)
    expect(conflictReasons.some(r => r.includes('Coincidência direta'))).toBe(true)
    expect(unavailableReasons).toHaveLength(0)
  })
})

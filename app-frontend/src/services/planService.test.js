import { describe, it, expect, beforeEach, afterEach } from 'vitest'

const store = new Map()
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size }
}
const { dataService } = await import('./dataService.js')
const { curriculumService } = await import('./curriculumService.js')
const { predictionService } = await import('./predictionService.js')
const { completeElectives, completionMessage, getChosenElectives, getElectiveCandidates, getProgressAt, getSemesterCards, isPlanStale, makeScheduleCheck, placeholderCredits, regeneratePlan, resolveSubject, semesterLabel, simulateFailure, sumPlanCredits } = await import('./planService.js')
const { pendingRequirements } = await import('../utils/requirements.js')

const codes = list => list.map(c => c.code)

afterEach(() => curriculumService.setSelectedCourse('CIC'))
const select = (course) => {
  store.clear()
  curriculumService.setSelectedCourse(course)
}

describe.each(['CIC', 'ECP', 'ELE'])('completeElectives (%s, real data)', (course) => {
  beforeEach(() => select(course))

  const generate = () => predictionService.generateGraduationPlan({
    subjects: curriculumService.getCurriculumSubjects(course),
    electiveCreditsRemaining: curriculumService.getGraduationRequirements(course).elective
  }).semesters.map(sem => codes(sem.subjects))

  it('picks electives the student can take by then, without repeating any', () => {
    const plan = generate()
    const { semesters, found, replaced } = completeElectives(plan, course)
    expect(found).toBe(plan.flat().filter(placeholderCredits).length)
    expect(replaced).toBeGreaterThan(0)
    expect(new Set(semesters.flat().filter(c => !placeholderCredits(c))).size)
      .toBe(semesters.flat().filter(c => !placeholderCredits(c)).length)

    semesters.forEach((sem, semIndex) => sem.forEach((code, i) => {
      if (code === plan[semIndex][i]) return
      const elective = resolveSubject(code, course)
      expect(elective.credits).toBe(placeholderCredits(plan[semIndex][i]))
      expect(pendingRequirements(elective, getProgressAt(semesters, semIndex, course))).toEqual([])
      expect(dataService.countsAsElective(code, course)).toBe(true)
    }))
  })

  it('survives a recalculation, without changing the elective credits of the plan', () => {
    const { semesters } = completeElectives(generate(), course)
    const chosen = getChosenElectives(semesters, 0, course)
    const required = curriculumService.getGraduationRequirements(course).elective
    const again = predictionService.generateGraduationPlan({
      subjects: curriculumService.getCurriculumSubjects(course),
      electiveCreditsRemaining: required,
      fixedElectives: chosen
    }).semesters
    chosen.forEach(({ code, semester }) => expect(codes(again[semester].subjects)).toContain(code))
    expect(again.flatMap(sem => sem.subjects).filter(s => s.isElective).reduce((sum, s) => sum + s.credits, 0)).toBe(required)
  })

  it('respects the restricted electives preference', () => {
    const { semesters } = completeElectives(generate(), course, { avoidRestrictedElectives: true })
    const restricted = dataService.getRestrictedCodes(course)
    const electives = semesters.flat().filter(c => resolveSubject(c, course).isElective)
    expect(electives.filter(c => restricted.has(c))).toEqual([])
  })
})

describe('plan progress (ECP)', () => {
  beforeEach(() => select('ECP'))

  it('adds up what was completed and what the plan has before the semester', () => {
    dataService.saveCompletedCourses(['INF01202'])
    const progress = getProgressAt([['MAT01353', 'ELETIVA-4'], ['FIS01181']], 1, 'ECP')
    expect([...progress.completed].sort()).toEqual(['INF01202', 'MAT01353'])
    expect(progress).toMatchObject({ mandatoryCredits: 12, electiveCredits: 4 })
  })

  it('never offers the equivalent of a mandatory course or a graduation project as elective', () => {
    const offered = codes(getElectiveCandidates([['ELETIVA-4']], 0, 'ECP'))
    expect(offered).not.toContain('MAT02050')
    expect(codes(dataService.getElectiveCatalog('ECP'))).not.toContain('TCC-CIC')
  })

  it('unlocks an elective only after its credit threshold and its elective prerequisites', () => {
    const catalog = dataService.getElectiveCatalog('ECP')
    const isElective = new Set(codes(catalog))
    const byCredits = catalog.find(c => c.min_credits_required === 94)
    const chained = catalog.find(c => !c.min_credits_required && c.prerequisites.length === 1 && isElective.has(c.prerequisites[0]))
    expect(codes(getElectiveCandidates([[], []], 1, 'ECP'))).not.toContain(byCredits.code)
    expect(codes(getElectiveCandidates([[], []], 1, 'ECP'))).not.toContain(chained.code)
    expect(codes(getElectiveCandidates([chained.prerequisites, []], 1, 'ECP'))).toContain(chained.code)
    const mandatory = codes(curriculumService.getCurriculumSubjects('ECP'))
    expect(codes(getElectiveCandidates([mandatory, []], 1, 'ECP'))).toContain(byCredits.code)
  })

  it('offers first the electives with sections today', () => {
    const offered = new Set(dataService.getOfferedTurmas('ECP').map(t => t.course_code))
    const mandatory = codes(curriculumService.getCurriculumSubjects('ECP'))
    const hasSections = codes(getElectiveCandidates([mandatory, []], 1, 'ECP')).map(c => offered.has(c))
    expect(hasSections).toContain(false)
    expect(hasSections.lastIndexOf(true)).toBe(hasSections.indexOf(false) - 1)
  })

  it('shows an unknown code instead of dropping it', () => {
    expect(getSemesterCards([['XYZ00000', 'ELETIVA-2']], 'ECP')[0])
      .toMatchObject({ totalCredits: 2, subjects: [{ code: 'XYZ00000' }, { isPlaceholder: true }] })
  })
})

describe('semesterLabel', () => {
  it.each([['2026/2', 0, '2026/2'], ['2026/2', 1, '2027/1'], ['2026/2', 4, '2028/2'], ['2027/1', 1, '2027/2'], ['2027/1', 2, '2028/1']])(
    '%s + %i = %s', (start, index, label) => expect(semesterLabel(start, index)).toBe(label))

  it('numbers the semesters of an old saved plan, without a start', () => {
    expect(semesterLabel(undefined, 0)).toBe('1º Semestre')
    expect(semesterLabel('lixo', 2)).toBe('3º Semestre')
  })
})

describe('getPlanStart', () => {
  beforeEach(() => select('ECP'))

  it('is the current semester by default, and never one that has passed', () => {
    const current = dataService.getCurrentSemester()
    expect(dataService.getPlanStart()).toBe(current)
    dataService.savePlanStart(semesterLabel(current, 1))
    expect(dataService.getPlanStart()).toBe(semesterLabel(current, 1))
    dataService.savePlanStart('2020/1')
    expect(dataService.getPlanStart()).toBe(current)
  })
})

// O TCC exige os 166 créditos da matriz inteira, que quem é dispensado nunca alcança.
describe('regeneratePlan with courses waived by entry semester (CIC)', () => {
  beforeEach(() => select('CIC'))

  it.each(['2022/2', '2023/1', '2023/2', '2024/1', '2025/2'])('plans the rest of the course, up to the TCC, for who entered in %s', (entry) => {
    const whole = regeneratePlan([], 0, 'CIC', { creditLimit: 24 }).semesters
    dataService.saveEntrySemester(entry)
    expect(isPlanStale(whole, 'CIC')).toBe(true)
    const { semesters, unscheduled } = regeneratePlan([], 0, 'CIC', { creditLimit: 24 })
    expect(unscheduled).toEqual([])
    expect(semesters.at(-1)).toContain('TCC')
    const planned = semesters.flat()
    const waived = dataService.getWaivedCourses()
    expect(planned.filter(code => waived.includes(code))).toEqual([])
    expect(planned.filter(code => !placeholderCredits(code)).length).toBe(curriculumService.getCurriculumSubjects('CIC').length - waived.length)
    expect(isPlanStale(semesters, 'CIC')).toBe(false)
  })
})

describe('isPlanStale', () => {
  beforeEach(() => select('ECP'))

  it('notices a pending course missing from the plan and a completed one still in it', () => {
    const { semesters } = regeneratePlan([], 0, 'ECP', { creditLimit: 24 })
    expect(isPlanStale(semesters, 'ECP')).toBe(false)
    expect(isPlanStale(semesters.slice(1), 'ECP')).toBe(true)
    dataService.saveCompletedCourses(['INF01202'])
    expect(isPlanStale(semesters, 'ECP')).toBe(true)
  })

  // INF01092 já apareceu como eletiva da ECP, mas não é da matriz: há planos salvos com ela.
  it('notices an elective that left the catalog, which a recalculation replaces', () => {
    const { semesters } = regeneratePlan([], 0, 'ECP', { creditLimit: 24 })
    const old = semesters.map(sem => sem.map(code => code))
    const slot = old.findIndex(sem => sem.includes('ELETIVA-4'))
    old[slot].splice(old[slot].indexOf('ELETIVA-4'), 1, 'INF01092')
    expect(isPlanStale(old, 'ECP')).toBe(true)
    expect(getChosenElectives(old, 0, 'ECP')).toEqual([])
    const again = regeneratePlan(old, 0, 'ECP', { creditLimit: 24 }).semesters
    expect(again.flat()).not.toContain('INF01092')
    expect(isPlanStale(again, 'ECP')).toBe(false)
  })
})

describe.each(['CIC', 'ECP', 'ELE'])('simulateFailure (%s, real data)', (course) => {
  beforeEach(() => select(course))
  const options = { creditLimit: curriculumService.getCourseInfo(course).credit_limit }
  const plan = () => regeneratePlan([], 0, course, options).semesters
  const subjects = () => curriculumService.getCurriculumSubjects(course)

  // [curso, reprovada, o que ela adia, atraso]: no CIC sobra espaço para refazer INF01202. Na ECP, sem
  // ENG04010 faltam créditos obrigatórios para ECP99001.
  it.each([
    ['ECP', 'MAT01353', 'MAT01354', 1], ['ECP', 'ENG04010', 'ECP99001', 1],
    ['CIC', 'INF01100', 'TCC', 1], ['CIC', 'INF01202', 'INF01075', 0],
    ['ELE', 'ENG04076', 'ENG04032', 1]
  ].filter(([c]) => c === course))('%s: failing %s postpones %s and delays graduation by %i', (_, failed, dependent, expected) => {
    const { delay, postponed } = simulateFailure(plan(), failed, course, options)
    expect(delay).toBe(expected)
    expect(codes(postponed)).toContain(dependent)
    expect(codes(postponed)).not.toContain(failed)
  })

  it('does not delay it for a course nothing depends on, when a later semester has room', () => {
    const semesters = plan()
    const required = new Set(subjects().flatMap(s => s.prerequisites))
    const code = semesters.slice(0, -3).flat().find(c => !placeholderCredits(c) && !required.has(c))
    const roomy = { creditLimit: 40 }
    expect(simulateFailure(semesters, code, course, roomy)).toMatchObject({ delay: 0 })
  })

  it('delays by one semester a failure in the last one, and never changes the plan it receives', () => {
    const semesters = plan()
    const copy = structuredClone(semesters)
    const code = semesters.at(-1).find(c => !placeholderCredits(c))
    expect(simulateFailure(semesters, code, course, options)).toEqual({ delay: 1, postponed: [] })
    expect(semesters).toEqual(copy)
  })
})

describe('sumPlanCredits', () => {
  it('separates mandatory credits from elective ones, chosen or not', () => {
    const elective = dataService.getElectiveCatalog('ECP').find(c => c.credits === 4)
    const cards = getSemesterCards([['INF01202', 'ELETIVA-4'], ['MAT01353', elective.code]], 'ECP')
    expect(sumPlanCredits(cards)).toEqual({ mandatory: 12, elective: 8 })
  })
})

describe('makeScheduleCheck', () => {
  const section = (course_code, day_of_week) => ({
    course_code, section_code: 'A', semester: dataService.getCurrentSemester(),
    schedules: [{ day_of_week, start_time: '08:30:00', end_time: '10:10:00', room: '' }]
  })
  const course = code => ({ code, name: code })
  beforeEach(() => {
    select('ECP')
    dataService.saveCustomTurmas([section('AAA', 'Segunda-feira'), section('BBB', 'Segunda-feira'), section('CCC', 'Terça-feira')])
  })

  it('says which courses a candidate clashes with', () => {
    const check = makeScheduleCheck('ECP')
    expect(check([course('AAA')], course('CCC'))).toBe(null)
    expect(check([course('AAA')], course('BBB'))).toBe('conflita com as turmas atuais de AAA')
  })

  it('ignores courses without sections today, chosen or candidate', () => {
    const check = makeScheduleCheck('ECP')
    expect(check([course('AAA')], course('ZZZ'))).toBe(null)
    expect(check([course('ZZZ'), course('AAA')], course('BBB'))).toBe('conflita com as turmas atuais de AAA')
  })

  it('lets everything through once its time is over, instead of freezing the page', () => {
    expect(makeScheduleCheck('ECP', -1)([course('AAA')], course('BBB'))).toBe(null)
  })
})

describe('completionMessage', () => {
  it('tells how many electives were found, and how many did not fit', () => {
    expect(completionMessage(0, 0, 0)).toEqual([expect.stringContaining('Nenhuma eletiva'), 'info'])
    expect(completionMessage(3, 3, 0)).toEqual(['3 de 3 eletiva(s) completada(s) com sucesso!', 'success'])
    expect(completionMessage(3, 1, 2)[0]).toContain('2 vaga(s) sem opção compatível')
  })
})

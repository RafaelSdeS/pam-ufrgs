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
const { completeElectives, getChosenElectives, getElectiveCandidates, getProgressAt, getSemesterCards, placeholderCredits, resolveSubject } = await import('./planService.js')
const { pendingRequirements } = await import('../utils/requirements.js')

const codes = list => list.map(c => c.code)

afterEach(() => curriculumService.setSelectedCourse('CIC'))
const select = (course) => {
  store.clear()
  curriculumService.setSelectedCourse(course)
}

describe.each(['CIC', 'ECP'])('completeElectives (%s, real data)', (course) => {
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

  it('shows an unknown code instead of dropping it', () => {
    expect(getSemesterCards([['XYZ00000', 'ELETIVA-2']], 'ECP')[0])
      .toMatchObject({ totalCredits: 2, subjects: [{ code: 'XYZ00000' }, { isPlaceholder: true }] })
  })
})

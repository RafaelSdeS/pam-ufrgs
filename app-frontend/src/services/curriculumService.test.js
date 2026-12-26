import { describe, it, expect } from 'vitest'

// curriculumService reads localStorage at module load time (ref(localStorage.getItem(...))),
// so it must be stubbed before the dynamic import below runs (static imports are hoisted).
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
const { curriculumService } = await import('./curriculumService.js')

describe('normalizeCurriculumCode', () => {
  it('normalizes CIC aliases', () => {
    expect(curriculumService.normalizeCurriculumCode('cc')).toBe('CIC')
    expect(curriculumService.normalizeCurriculumCode('Ciência da Computação')).toBe('CIC')
    expect(curriculumService.normalizeCurriculumCode('cic')).toBe('CIC')
  })

  it('normalizes ECP aliases', () => {
    expect(curriculumService.normalizeCurriculumCode('ec')).toBe('ECP')
    expect(curriculumService.normalizeCurriculumCode('Engenharia de Computação')).toBe('ECP')
    expect(curriculumService.normalizeCurriculumCode('engcomp')).toBe('ECP')
  })

  it('returns empty string for falsy input', () => {
    expect(curriculumService.normalizeCurriculumCode('')).toBe('')
    expect(curriculumService.normalizeCurriculumCode(null)).toBe('')
  })
})

describe('matchesSelectedCurriculum', () => {
  it('matches when the selected course is in the list, regardless of case/alias', () => {
    expect(curriculumService.matchesSelectedCurriculum(['cc', 'ecp'], 'CIC')).toBe(true)
  })

  it('does not match when absent from the list', () => {
    expect(curriculumService.matchesSelectedCurriculum(['ecp'], 'CIC')).toBe(false)
  })

  it('treats an empty/missing list as matching everything', () => {
    expect(curriculumService.matchesSelectedCurriculum([], 'CIC')).toBe(true)
    expect(curriculumService.matchesSelectedCurriculum(null, 'CIC')).toBe(true)
  })
})

describe('getGraduationRequirements', () => {
  it('returns CIC requirements by default/unknown code', () => {
    expect(curriculumService.getGraduationRequirements('bogus')).toEqual({ mandatory: 166, elective: 16, complementary: 6 })
  })

  it('returns ECP requirements', () => {
    expect(curriculumService.getGraduationRequirements('ec')).toEqual({ mandatory: 148, elective: 46, complementary: 6 })
  })
})

describe('getCourseName', () => {
  it('drops the acronym, and gives back a course it does not know', () => {
    expect(curriculumService.getCourseName('cc')).toBe('Ciência da Computação')
    expect(curriculumService.getCourseName('ECP')).toBe('Engenharia de Computação')
    expect(curriculumService.getCourseName('XYZ')).toBe('XYZ')
  })
})

describe('isElectiveItem', () => {
  it('trusts the saved mark, and looks at the curriculum for an old schedule without it', () => {
    expect(curriculumService.isElectiveItem({ course_code: 'INF01202', is_elective: true })).toBe(true)
    expect(curriculumService.isElectiveItem({ course_code: 'XYZ00000', is_elective: false })).toBe(false)
    expect(curriculumService.isElectiveItem({ course_code: 'INF01202' })).toBe(false)
    expect(curriculumService.isElectiveItem({ course_code: 'XYZ00000' })).toBe(true)
  })
})

// Um código errado num pré-requisito trancaria a previsão sem aviso.
const COURSES = curriculumService.getCoursesList().map(c => c.code)

describe.each(COURSES)('curriculum data (%s)', (course) => {
  const subjects = curriculumService.getCurriculumSubjects(course)

  it('has each course once, adding up to the mandatory credits of the degree', () => {
    expect(new Set(subjects.map(s => s.code)).size).toBe(subjects.length)
    expect(subjects.reduce((sum, s) => sum + s.credits, 0)).toBe(curriculumService.getGraduationRequirements(course).mandatory)
  })

  it('only requires courses from earlier semesters', () => {
    const semesterOf = new Map(subjects.map(s => [s.code, s.semester]))
    const wrong = subjects.flatMap(s => s.prerequisites.filter(p => !(semesterOf.get(p) < s.semester)).map(p => `${s.code} <- ${p}`))
    expect(wrong).toEqual([])
  })
})

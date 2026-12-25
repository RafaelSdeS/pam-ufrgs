import { describe, it, expect, beforeEach } from 'vitest'

const store = new Map()
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
}
const { curriculumService } = await import('./curriculumService.js')
const { dataService } = await import('./dataService.js')
const { createFilters, scheduleOptionsService } = await import('./scheduleOptionsService.js')

const lesson = (course_code, section_code, day_of_week, start_time, campus) => ({ course_code, section_code, day_of_week, start_time, end_time: start_time.replace(':30', ':59'), campus })
const near = { items: [lesson('A', '1', 'Segunda-feira', '08:30', 'Vale'), lesson('B', '1', 'Segunda-feira', '09:30', 'Centro')] }
const far = { items: [lesson('A', '1', 'Segunda-feira', '08:30', 'Vale'), lesson('B', '2', 'Terça-feira', '08:30', 'Centro')] }
const other = { items: [lesson('A', '2', 'Quarta-feira', '08:30', 'Vale'), lesson('B', '2', 'Terça-feira', '08:30', 'Centro')] }
const options = [near, far, other]

describe('filter', () => {
  const filter = extra => scheduleOptionsService.filter(options, { ...createFilters(), ...extra })

  it('drops the options without 1h to change campus, unless told otherwise', () => {
    expect(filter()).toEqual([far, other])
    expect(filter({ avoidTightCampus: false })).toEqual(options)
  })

  it('keeps only the options with the pinned sections', () => {
    expect(filter({ fixedSections: { A: '1' } })).toEqual([far])
    expect(filter({ fixedSections: { A: '2', B: '1' } })).toEqual([])
  })

  it('ignores the pin of a course that is no longer in the options', () => {
    const fixedSections = { A: '2', C: '1' }
    expect(scheduleOptionsService.activePins(options, { fixedSections })).toEqual({ A: '2' })
    expect(filter({ fixedSections })).toEqual([other])
  })
})

describe('generate', () => {
  const course = code => dataService.getCourseByCode(code)
  beforeEach(() => {
    store.clear()
    curriculumService.setSelectedCourse('CIC')
  })

  it('has nothing to say without courses', () => {
    expect(scheduleOptionsService.generate()).toEqual({ options: [], conflictReasons: [], unavailableReasons: [], restrictedReasons: [] })
  })

  it('uses the saved courses, and says which campus each class is in', () => {
    dataService.saveDesiredCourses([course('INF01203'), course('MAT01354')])
    const { options, conflictReasons } = scheduleOptionsService.generate()
    expect(options.length).toBeGreaterThan(0)
    expect(conflictReasons).toEqual([])
    for (const { items } of options) {
      expect(new Set(items.map(item => item.course_code))).toEqual(new Set(['INF01203', 'MAT01354']))
      expect(items.every(item => item.campus === 'Vale' && !item.is_elective)).toBe(true)
    }
  })

  it('explains why there is no option, looking only at the essential courses', () => {
    const allWeek = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].map(day_of_week =>
      ({ restriction_type: 'hard_block', day_of_week, start_time: '07:00:00', end_time: '23:00:00' }))
    const { options, conflictReasons } = scheduleOptionsService.generate([course('INF01203'), { ...course('MAT01354'), optional: true }], allWeek)
    expect(options).toEqual([])
    expect(conflictReasons).toHaveLength(1)
    expect(conflictReasons[0]).toContain('ESTRUTURAS DE DADOS')
  })
})

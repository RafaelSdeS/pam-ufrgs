import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// dataService imports curriculumService, which reads localStorage at module load time,
// so it must be stubbed before the dynamic import below runs (static imports are hoisted).
// Real in-memory store (not a no-op stub) so round-trip tests below can actually persist.
const store = new Map()
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size }
}
const { default: academicData } = await import('../data/academic_data.json')
const { dataService } = await import('./dataService.js')
const { curriculumService } = await import('./curriculumService.js')

describe('current semester', () => {
  beforeEach(() => store.clear())

  it('uses the latest imported semester, ignoring a stale one left in localStorage', () => {
    store.set('ufrgs_selected_semester', '2020/1')
    const current = dataService.getCurrentSemester()
    const semesters = academicData.turmas.cic.map(t => t.semester)
    expect(semesters).toContain(current)
    expect(semesters.every(s => s <= current)).toBe(true)
  })

  it('never mixes in the sections of a past semester, which stay in the imported file', () => {
    const [today] = dataService.getTurmas()
    const past = { ...today, semester: '2020/1', capacity: 999, capacity_by_curriculum: { CIC: 999 }, observacao: 'assunto antigo' }
    academicData.turmas.cic.unshift(past) // o importador deixa as antigas na frente
    try {
      const item = { course_code: today.course_code, section_code: today.section_code }
      expect(new Set(dataService.getTurmas().map(t => t.semester))).toEqual(new Set([dataService.getCurrentSemester()]))
      expect(dataService.getCourseObservation(today.course_code) || '').not.toContain('assunto antigo')
      expect(dataService.getItemObservation(item) || '').not.toContain('assunto antigo')
      expect(dataService.getSectionCapacity(item)).not.toBe(999)
      // Um link de grade antigo ainda abre com as turmas do semestre dele.
      expect(dataService.getTurmas('CIC', '2020/1')).toEqual([past])
    } finally {
      academicData.turmas.cic.shift()
    }
  })

  it('stops announcing an uploaded file once its semester is over', () => {
    dataService.saveCustomTurmas([{ course_code: 'INF01202', semester: dataService.getCurrentSemester() }])
    expect(dataService.getTurmasSourceInfo().isCustom).toBe(true)
    dataService.saveCustomTurmas([{ course_code: 'INF01202', semester: '2020/1' }])
    expect(dataService.getTurmasSourceInfo().isCustom).toBe(false)
  })
})

describe('eligible courses (ECP)', () => {
  const eligibleCodes = () => dataService.getEligibleCourses('ECP').map(c => c.code)

  beforeEach(() => {
    store.clear()
    curriculumService.setSelectedCourse('ECP')
  })
  afterEach(() => curriculumService.setSelectedCourse('CIC'))

  it('unlocks 2nd-semester courses without requiring CIC-only prerequisites', () => {
    dataService.saveCompletedCourses(['INF01202', 'MAT01353', 'FIS01181', 'ECP99002', 'INF05508'])
    expect(eligibleCodes()).toEqual(expect.arrayContaining(['INF01075', 'INF01203']))
  })

  it('unlocks electives from ECP courses alone, without CIC-only prerequisites', () => {
    dataService.saveCompletedCourses(['INF01203'])
    expect(eligibleCodes()).not.toContain('INF05029')
    dataService.saveCompletedCourses(['INF01203', 'INF05035'])
    expect(eligibleCodes()).toEqual(expect.arrayContaining(['INF01001', 'INF05029']))
  })

  it('unlocks ECP99001 with 136 mandatory and 20 elective credits, not with less', () => {
    // 146 créditos sem o próprio ECP99001 e os TGs.
    const mandatory = curriculumService.getCurriculumSubjects('ECP').map(s => s.code)
      .filter(c => !['ECP99001', 'TG-I-ECP', 'TG-II-ECP'].includes(c))
    const canTake = (codes, electiveCredits) => {
      dataService.saveCompletedCourses(codes)
      dataService.saveExtraElectiveCredits(electiveCredits)
      return eligibleCodes().includes('ECP99001')
    }
    const with136 = mandatory.filter(c => !['MAT01167', 'INF01203'].includes(c)) // 6 + 4 créditos
    expect(canTake(mandatory, 19)).toBe(false)
    expect(canTake(with136, 20)).toBe(true)
    expect(canTake(with136.filter(c => c !== 'INF01082'), 20)).toBe(false)
  })
})

describe('courses waived by entry semester (CIC)', () => {
  beforeEach(() => {
    store.clear()
    curriculumService.setSelectedCourse('CIC')
  })
  const waivedFor = semester => {
    dataService.saveEntrySemester(semester)
    return dataService.getWaivedCourses().sort()
  }

  it('follows the official limits, and waives nothing before the student answers', () => {
    expect(dataService.getWaivedCourses()).toEqual([])
    expect(waivedFor('2026/1')).toEqual([])
    expect(waivedFor('2025/2')).toEqual(['INF01088'])
    expect(waivedFor('2024/1')).toEqual(['INF01088', 'INF99003'])
    expect(waivedFor('2023/2')).toEqual(['INF01008', 'INF01017', 'INF01088', 'INF99003'])
    expect(waivedFor('2023/1')).toEqual(['INF01008', 'INF01017', 'INF01045', 'INF01088', 'INF01100', 'INF99003'])
    expect(waivedFor('2022/2')).toEqual(['INF01008', 'INF01017', 'INF01045', 'INF01088', 'INF01100', 'INF99003', 'INF99004'])
    expect(dataService.getWaivedCourses('ECP')).toEqual([])
  })

  it('only waives courses of the curriculum', () => {
    const mandatory = curriculumService.getCurriculumSubjects('CIC').map(s => s.code)
    expect(mandatory).toEqual(expect.arrayContaining(Object.keys(curriculumService.getEntryWaivers('CIC'))))
  })

  it('asks for the whole curriculum when nothing is waived', () => {
    for (const course of ['CIC', 'ECP', 'ELE']) {
      const subjects = dataService.getStudentSubjects(course)
      expect(subjects.reduce((sum, s) => sum + s.credits, 0)).toBe(curriculumService.getGraduationRequirements(course).mandatory)
      expect(subjects).toMatchObject(curriculumService.getCurriculumSubjects(course))
    }
  })

  it('unlocks what depends on a waived course, without offering it or giving its credits', () => {
    const eligible = () => dataService.getEligibleCourses().map(c => c.code)
    expect(eligible()).not.toContain('INF01091') // exige INF01008
    dataService.saveEntrySemester('2023/2')
    expect(eligible()).toContain('INF01091')
    expect(eligible()).not.toContain('INF01008')
    expect(dataService.getProgress().mandatoryCredits).toBe(0)
  })

  it('counts a waived course that the student took anyway as any other', () => {
    dataService.saveEntrySemester('2023/2')
    dataService.saveCompletedCourses(['INF01017'])
    expect(dataService.getWaivedCourses()).not.toContain('INF01017')
    expect(dataService.getProgress().mandatoryCredits).toBe(4)
    expect(dataService.getCompletedCourses()).toEqual(['INF01017']) // as dispensadas não são gravadas como cursadas
  })
})

describe('user data backup', () => {
  beforeEach(() => store.clear())

  it('restores exported data, replacing what was there and leaving other keys alone', () => {
    dataService.saveCompletedCourses(['INF01202'])
    const backup = dataService.exportUserData()

    store.clear()
    store.set('theme', 'dark')
    dataService.saveDesiredCourses([{ code: 'INF01203' }])
    dataService.importUserData(backup)

    expect(dataService.getCompletedCourses()).toEqual(['INF01202'])
    expect(dataService.getDesiredCourses()).toEqual([])
    expect(store.get('theme')).toBe('dark')
  })

  it('clears only the app data, keeping other sites on the same origin', () => {
    dataService.saveCompletedCourses(['INF01202'])
    store.set('outro_site', 'x')
    dataService.clearUserData()
    expect([...store.keys()]).toEqual(['outro_site'])
  })

  it.each(['not json', 'null', '[]', '{"other":"x"}', '{"ufrgs_x":1}'])('rejects %s without touching current data', (text) => {
    dataService.saveCompletedCourses(['INF01202'])
    expect(() => dataService.importUserData(text)).toThrow()
    expect(dataService.getCompletedCourses()).toEqual(['INF01202'])
  })

  it('rolls back when writing fails halfway', () => {
    dataService.saveCompletedCourses(['INF01202'])
    const original = localStorage.setItem
    localStorage.setItem = (k, v) => {
      if (k === 'ufrgs_big') throw new Error('QuotaExceededError')
      original(k, v)
    }
    try {
      expect(() => dataService.importUserData('{"ufrgs_a":"1","ufrgs_big":"2"}')).toThrow()
    } finally {
      localStorage.setItem = original
    }
    expect(dataService.getCompletedCourses()).toEqual(['INF01202'])
    expect(store.has('ufrgs_a')).toBe(false)
  })
})

describe('completed courses', () => {
  beforeEach(() => store.clear())

  it('toggles a course on and off', () => {
    expect(dataService.toggleCompletedCourse('inf01202')).toEqual(['INF01202'])
    expect(dataService.toggleCompletedCourse('INF01202')).toEqual([])
  })

  it('expands equivalent courses (MAT02219 <-> MAT02050) when reading back', () => {
    dataService.saveCompletedCourses(['MAT02219'])
    const completed = dataService.getCompletedCourses()
    expect(completed).toContain('MAT02219')
    expect(completed).toContain('MAT02050')
  })

  it.each(['MAT02219', 'MAT02050'])('unmarking %s also unmarks its equivalent, so it stays unmarked', (code) => {
    dataService.saveCompletedCourses(['INF01202', 'MAT02219'])
    dataService.toggleCompletedCourse(code)
    expect(dataService.getCompletedCourses()).toEqual(['INF01202'])
  })

  it.each(['MAT02219', 'MAT02050'])('counts %s once, as mandatory, never as elective credits', (code) => {
    dataService.saveCompletedCourses([code])
    expect(dataService.getCompletedCreditsByType('CIC')).toEqual({ mandatory: 4, elective: 0 })
  })

  it('still counts a regular elective', () => {
    const elective = dataService.getElectiveCatalog('CIC').find(c => c.code !== 'MAT02050' && c.credits === 4)
    dataService.saveCompletedCourses(['MAT02219', elective.code])
    expect(dataService.getCompletedCreditsByType('CIC')).toEqual({ mandatory: 4, elective: 4 })
  })
})

describe('elective credits outside the catalog', () => {
  beforeEach(() => store.clear())

  it('adds them to the elective credits, but never to the mandatory ones', () => {
    dataService.saveCompletedCourses(['MAT02219'])
    dataService.saveExtraElectiveCredits(6)
    expect(dataService.getCompletedCreditsByType('CIC')).toEqual({ mandatory: 4, elective: 6 })
    expect(dataService.getProgress('CIC').electiveCredits).toBe(6)
  })

  it.each(['', null, -3, 'abc'])('treats %s as zero', (value) => {
    dataService.saveExtraElectiveCredits(value)
    expect(dataService.getExtraElectiveCredits()).toBe(0)
  })
})

describe('getSemesterDates', () => {
  beforeEach(() => store.clear())
  afterEach(() => vi.restoreAllMocks())

  it('uses the official dates until the student gives other ones', () => {
    vi.spyOn(dataService, 'getCurrentSemester').mockReturnValue('2026/2')
    expect(dataService.getSemesterDates()).toEqual({ start: '2026-08-05', end: '2026-12-23' })
    dataService.saveSemesterDates({ start: '2026-08-14', end: '2026-12-18' })
    expect(dataService.getSemesterDates()).toEqual({ start: '2026-08-14', end: '2026-12-18' })
  })

  it('has no dates for a semester that is not in the list', () => {
    vi.spyOn(dataService, 'getCurrentSemester').mockReturnValue('2050/1')
    expect(dataService.getSemesterDates()).toEqual({})
  })
})

describe('my schedule', () => {
  beforeEach(() => store.clear())
  const items = [{ course_code: 'INF01202', section_code: dataService.getTurmas().find(t => t.course_code === 'INF01202').section_code }]

  it('is the marked one, as long as it is from the current semester', () => {
    const semester = dataService.getCurrentSemester()
    dataService.saveSavedSchedules([{ id: 1, items, semester }, { id: 2, items, semester, isMine: true }])
    expect(dataService.getMySchedule().id).toBe(2)
    dataService.saveSavedSchedules([{ id: 2, items, semester: '2020/1', isMine: true }])
    expect(dataService.getMySchedule()).toBe(null)
  })

  it('accepts an old schedule, saved without a semester, only while its sections exist', () => {
    expect(dataService.isFromCurrentSemester({ items })).toBe(true)
    expect(dataService.isFromCurrentSemester({ items: [...items, { course_code: 'INF01202', section_code: 'ZZ' }] })).toBe(false)
  })
})

describe('desired courses', () => {
  beforeEach(() => store.clear())

  it('round-trips the desired course list', () => {
    dataService.saveDesiredCourses([{ code: 'INF01202' }])
    expect(dataService.getDesiredCourses()).toEqual([{ code: 'INF01202' }])
  })

  it('backs up the desired list only on the first preview, and restores it', () => {
    dataService.saveDesiredCourses([{ code: 'INF01202' }])
    dataService.previewDesiredCourses([{ code: 'INF01203' }])
    dataService.previewDesiredCourses([{ code: 'INF01120' }]) // second call must not overwrite the backup
    expect(dataService.hasDesiredCoursesBackup()).toBe(true)

    dataService.restoreDesiredCoursesBackup()
    expect(dataService.getDesiredCourses()).toEqual([{ code: 'INF01202' }])
    expect(dataService.hasDesiredCoursesBackup()).toBe(false)
  })
})

describe('restrictions', () => {
  beforeEach(() => store.clear())

  it('keeps a well-formed time restriction and a well-formed professor preference', () => {
    const list = [
      { restriction_type: 'hard_block', day_of_week: 'Segunda', start_time: '08:00', end_time: '10:00' },
      { restriction_type: 'professor_preference', course_id: 'INF01202', preferred_professor: 'João' }
    ]
    dataService.saveRestrictions(list)
    expect(dataService.getRestrictions()).toEqual(list)
  })

  it('reads an old block, saved without a type and with the names in Portuguese', () => {
    dataService.saveRestrictions([{ dia: 'Segunda', horario_inicio: '08:00', horario_fim: '10:00' }])
    expect(dataService.getRestrictions()).toEqual([{ restriction_type: 'hard_block', day_of_week: 'Segunda', start_time: '08:00', end_time: '10:00' }])
  })

  it('keeps a preferred shift, which has no day', () => {
    const list = [{ restriction_type: 'preferred_window', start_time: '07:00:00', end_time: '12:30:00' }]
    dataService.saveRestrictions(list)
    expect(dataService.getRestrictions()).toEqual(list)
  })

  it('drops incomplete time restrictions and professor preferences missing a name', () => {
    const list = [
      { dia: 'Segunda', horario_inicio: '', horario_fim: '10:00' },
      { restriction_type: 'professor_preference', course_id: 'INF01202' }
    ]
    dataService.saveRestrictions(list)
    expect(dataService.getRestrictions()).toEqual([])
  })
})

describe('data per course', () => {
  beforeEach(() => {
    store.clear()
    curriculumService.setSelectedCourse('CIC')
  })
  afterEach(() => curriculumService.setSelectedCourse('CIC'))

  it('never mixes CIC and ECP', () => {
    dataService.saveDesiredCourses([{ code: 'INF01202' }])
    dataService.saveCustomTurmas([{ course_code: 'INF01202', section_code: 'Q', semester: dataService.getCurrentSemester() }])
    curriculumService.setSelectedCourse('ECP')
    expect(dataService.getDesiredCourses()).toEqual([])
    expect(dataService.getTurmasSourceInfo().isCustom).toBe(false)
    dataService.saveDesiredCourses([{ code: 'ENG10001' }])
    curriculumService.setSelectedCourse('CIC')
    expect(dataService.getDesiredCourses()).toEqual([{ code: 'INF01202' }])
  })

  it('gives to CIC, and only to it, what was saved before the app had two courses', () => {
    store.set('ufrgs_pma_completed_courses', '["INF01202"]')
    curriculumService.setSelectedCourse('ECP')
    expect(dataService.getCompletedCourses()).toEqual([])
    curriculumService.setSelectedCourse('CIC')
    expect(dataService.getCompletedCourses()).toEqual(['INF01202'])
    expect(store.has('ufrgs_pma_completed_courses')).toBe(false)
  })

  it.each(['{corrompido', 'null', '3', '{"a":1}'])('reads %s as an empty list', (raw) => {
    store.set('ufrgs_pma_desired_courses_CIC', raw)
    expect(dataService.getDesiredCourses()).toEqual([])
  })

  it('reads a list as an empty object, where an object is expected', () => {
    store.set('ufrgs_pma_frozen_courses_CIC', '["INF01202"]')
    expect(dataService.getFrozenCourses()).toEqual({})
  })
})

describe('plan settings', () => {
  beforeEach(() => store.clear())

  it('limits a semester to 24 credits until the student gives a valid number', () => {
    expect(dataService.getCreditLimit()).toBe(24)
    dataService.saveCreditLimit(18)
    expect(dataService.getCreditLimit()).toBe(18)
    for (const invalid of [0, -4, '', 'abc']) {
      dataService.saveCreditLimit(invalid)
      expect(dataService.getCreditLimit()).toBe(24)
    }
  })

  it('fills in the preferences that did not exist when they were saved', () => {
    dataService.savePlanPreferences({ groupByCampus: true })
    expect(dataService.getPlanPreferences()).toMatchObject({ groupByCampus: true, avoidScheduleConflicts: true, maxHardSubjects: 2 })
  })
})

describe('setElectiveSemester', () => {
  beforeEach(() => store.clear())

  it('takes a free elective slot, moves to another semester and leaves the plan', () => {
    dataService.saveGraduationPlan([['INF01202', 'ELETIVA-4'], ['MAT01353']])
    expect(dataService.setElectiveSemester('INF01008', 4, 0)).toEqual([['INF01202', 'INF01008'], ['MAT01353']])
    expect(dataService.setElectiveSemester('INF01008', 4, 1)).toEqual([['INF01202'], ['MAT01353', 'INF01008']])
    expect(dataService.setElectiveSemester('INF01008', 4, 2)).toEqual([['INF01202'], ['MAT01353'], ['INF01008']])
    expect(dataService.setElectiveSemester('INF01008', 4)).toEqual([['INF01202'], ['MAT01353']])
    expect(dataService.getGraduationPlan()).toEqual([['INF01202'], ['MAT01353']])
  })

  it('does not take a slot of another size', () => {
    dataService.saveGraduationPlan([['ELETIVA-2']])
    expect(dataService.setElectiveSemester('INF01008', 4, 0)).toEqual([['ELETIVA-2', 'INF01008']])
  })
})

describe('sections', () => {
  // Código que não existe: as turmas oficiais, que mudam a cada importação, ficam de fora.
  const section = (section_code, extra) => ({ course_code: 'XYZ00000', section_code, semester: dataService.getCurrentSemester(), ...extra })
  beforeEach(() => store.clear())

  it('shows the places of the selected course, even when there are none', () => {
    const shared = { capacity: 30, capacity_by_curriculum: { CIC: 0, EC: 5 } }
    expect(dataService.getSectionCapacity(shared, 'CIC')).toBe(0)
    expect(dataService.getSectionCapacity(shared, 'ECP')).toBe(5)
    expect(dataService.getSectionCapacity({ capacity: 30 }, 'CIC')).toBe(30)
    expect(dataService.getSectionCapacity(null)).toBe(null)
  })

  it('looks up the places of a class saved without them', () => {
    dataService.saveCustomTurmas([section('Q', { capacity: 7 })])
    expect(dataService.getSectionCapacity({ course_code: 'XYZ00000', section_code: 'Q' })).toBe(7)
    expect(dataService.getSectionCapacity({ course_code: 'XYZ00000', section_code: 'ZZ' })).toBe(null)
  })

  it('shows the note of the section or, without one, those of the whole course', () => {
    dataService.saveCustomTurmas([section('A', { observacao: 'Só à noite ' }), section('B', { observacao: '' }), section('C', { observacao: 'EAD' })])
    expect(dataService.getItemObservation(section('A'))).toBe('Só à noite')
    expect(dataService.getItemObservation(section('B'))).toBe('Turma A: Só à noite\nTurma C: EAD')
  })

  it('says that a course has an equivalent one', () => {
    expect(dataService.getCourseObservation('MAT02050')).toContain('Equivalente a: MAT02219')
  })

  it('goes back to the official sections', () => {
    const official = dataService.getTurmas()
    dataService.saveCustomTurmas([section('Q')])
    expect(dataService.getOfferedTurmas().map(t => t.section_code)).toEqual(['Q'])
    dataService.resetToOfficialTurmas()
    expect(dataService.getTurmas()).toEqual(official)
  })
})

describe('getElectiveCatalog', () => {
  it.each(['CIC', 'ECP', 'ELE'])('has no graduation project, of any course (%s)', (course) => {
    const codes = dataService.getElectiveCatalog(course).map(c => c.code)
    expect(codes.filter(c => ['ECP99001', 'TG-I-ECP', 'TG-II-ECP', 'TCC-CIC', 'PD1-ELE', 'ELE99001'].includes(c))).toEqual([])
  })

  // Total de eletivas na matriz oficial de 2027/1 (sem as VAERE, de validação de créditos).
  it.each([['CIC', 105], ['ECP', 80], ['ELE', 63]])('has the electives of the official curriculum (%s)', (course, total) => {
    expect(dataService.getElectiveCatalog(course)).toHaveLength(total)
  })

  it('does not mix the electives of the two courses', () => {
    const [cic, ecp] = ['CIC', 'ECP'].map(course => dataService.getElectiveCatalog(course).map(c => c.code))
    expect(cic).toEqual(expect.arrayContaining(['INF01092', 'EDU03071', 'LET02720']))
    expect(ecp).toEqual(expect.arrayContaining(['ENG10026', 'EDU03071', 'INF05512']))
    expect(ecp).not.toContain('INF01092')
    expect(cic).not.toContain('ENG10026')
  })

  it.each(['CIC', 'ECP', 'ELE'])('only requires courses the app knows, or the requirement would be ignored (%s)', (course) => {
    const { known } = dataService.getProgress(course)
    const unknown = dataService.getElectiveCatalog(course).flatMap(c => c.prerequisites.filter(p => !known.has(p)).map(p => `${c.code}: ${p}`))
    expect(unknown).toEqual([])
  })
})

// Gestão Ambiental, Ecologia Aplicada ou Ciência, Tecnologia e Ambiente: a Elétrica pede uma das três.
describe('mandatory courses with a choice', () => {
  beforeEach(() => { store.clear(); curriculumService.setSelectedCourse('ELE') })
  afterEach(() => curriculumService.setSelectedCourse('CIC'))

  it('are fulfilled by any of them, only once', () => {
    dataService.saveCompletedCourses(['ENG09028'])
    expect(dataService.getCompletedCourses().sort()).toEqual(['BIO11010', 'ENG03010', 'ENG09028'])
    expect(dataService.getCompletedCreditsByType()).toEqual({ mandatory: 2, elective: 0 })
    expect(dataService.toggleCompletedCourse('BIO11010')).toEqual([])
  })

  it('are never electives, and belong to the same semester', () => {
    for (const code of ['BIO11010', 'ENG03010', 'ENG09028']) {
      expect(dataService.countsAsElective(code)).toBe(false)
      expect(curriculumService.getMandatorySubject(code)).toMatchObject({ code: 'BIO11010', semester: 7 })
    }
    expect(dataService.getCourseObservation('ENG09028')).toContain('Cursar uma dispensa as outras.')
  })

  it('only exist in the course that has them', () => {
    expect(curriculumService.getEquivalentCourses('MAT02219', 'ELE')).toEqual([])
    expect(curriculumService.getEquivalentCourses('MAT02219', 'CIC')).toEqual(['MAT02050'])
  })
})

describe('courses that do not count as elective credits', () => {
  beforeEach(() => store.clear())
  afterEach(() => curriculumService.setSelectedCourse('CIC'))

  // ECO02254 é "Adicional" na ECP e eletiva no CIC; INF01092 só existe na matriz do CIC.
  it.each([['CIC', 8], ['ECP', 0]])('are not added up (%s)', (course, elective) => {
    curriculumService.setSelectedCourse(course)
    dataService.saveCompletedCourses(['ECO02254', 'INF01092'])
    expect(dataService.getCompletedCreditsByType(course).elective).toBe(elective)
  })

  it('say so in their observation', () => {
    expect(dataService.getCourseObservation('ECO02254') || '').not.toContain('Não conta')
    curriculumService.setSelectedCourse('ECP')
    expect(dataService.getCourseObservation('ECO02254')).toContain('Não conta como crédito eletivo')
  })
})

describe('getScheduleTotalCredits', () => {
  it('counts each course once, whatever its number of classes', () => {
    const lesson = { course_code: 'INF01202' }
    expect(dataService.getScheduleTotalCredits([lesson, lesson, 'MAT01353'])).toBe(12)
    expect(dataService.getScheduleTotalCredits(null)).toBe(0)
  })
})

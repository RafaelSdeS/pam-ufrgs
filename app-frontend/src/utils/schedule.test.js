import { describe, it, expect } from 'vitest'
import {
  campusColor, campusDays, courseColors, dayIndex, formatDuration, formatPlace, formatRoom, formatSectionTimes, hasCampusWarning, hasInterCampusConflict, hasTimeConflict, layoutSchedule,
  normalizeDay, replaceSection, scheduleChanges, scheduleStats, sectionToItems, timeToMinutes, withoutSection
} from './schedule.js'
import { theme } from '../theme.js'

const turma = (course_code, section_code, ...schedules) => ({
  course_code, section_code, course_name: course_code, professor_name: 'Ana',
  schedules: schedules.map(([day_of_week, start_time, end_time, room = '']) => ({ day_of_week, start_time, end_time, room }))
})
const items = (...args) => sectionToItems(turma(...args), { isElective: false })

describe('days and times', () => {
  it('normalizes abbreviations, case and accents', () => {
    expect(['Seg', 'terça', 'Quarta-feira', 'SAB', 'Sábado'].map(normalizeDay))
      .toEqual(['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Sábado', 'Sábado'])
    expect(dayIndex('Domingo')).toBe(7)
  })

  it('passes through unrecognized values', () => {
    expect(normalizeDay('Feriado')).toBe('Feriado')
    expect(normalizeDay(null)).toBe('')
    expect(dayIndex('')).toBe(null)
  })

  it('converts times to minutes', () => {
    expect(timeToMinutes('08:30:00')).toBe(510)
    expect(timeToMinutes('')).toBe(0)
  })
})

describe('formatRoom', () => {
  it.each([
    ['SALA DE AULA 101 - Campus: Vale', 'Sala 101'],
    ['Lab 3 - Campus do Vale', 'Lab 3'],
    ['Campus: Centro', ''],
    ['Campus:', ''],
    ['', ''],
    [undefined, '']
  ])('%s -> %s', (room, expected) => expect(formatRoom(room)).toBe(expected))
})

describe('layoutSchedule', () => {
  it('shows Monday to Friday, and Saturday only when there is a class', () => {
    const weekday = items('INF01202', 'A', ['Segunda-feira', '10:30:00', '12:10:00'])
    const saturday = items('MAT02050', 'A1', ['Sábado', '08:30:00', '11:50:00'])

    expect(layoutSchedule(weekday).days.map(d => d.index)).toEqual([1, 2, 3, 4, 5])
    const { days, startHour, endHour } = layoutSchedule([...weekday, ...saturday])
    expect(days.at(-1)).toMatchObject({ name: 'Sábado', items: saturday })
    expect([startHour, endHour]).toEqual([8, 13])
  })

  it('handles an empty schedule', () => {
    expect(layoutSchedule([])).toMatchObject({ startHour: 8, endHour: 22 })
  })
})

describe('scheduleStats', () => {
  it('counts class days, free weekdays, idle time and the earliest start', () => {
    const all = [
      ...items('INF01202', 'A', ['Segunda-feira', '13:30', '15:10'], ['Quarta-feira', '10:30', '12:10']),
      ...items('INF01203', 'A', ['Segunda-feira', '08:30', '10:10'], ['Sábado', '08:30', '11:50'])
    ]
    expect(scheduleStats(all)).toEqual({
      activeDays: 3, freeDays: ['Terça-feira', 'Quinta-feira', 'Sexta-feira'], gapMinutes: 200, earliestStart: 510
    })
  })

  it('handles an empty schedule', () => {
    expect(scheduleStats([])).toMatchObject({ activeDays: 0, gapMinutes: 0, earliestStart: null })
  })

  it.each([[200, '3h20'], [60, '1h'], [510, '8h30'], [605, '10h05']])('formats %s minutes', (minutes, text) =>
    expect(formatDuration(minutes)).toBe(text))
})

describe('withoutSection', () => {
  it('removes only the given section, with all its classes', () => {
    const a = items('INF01202', 'A', ['Segunda-feira', '08:30', '10:10'], ['Quarta-feira', '08:30', '10:10'])
    const b = items('INF01203', 'A', ['Terça-feira', '08:30', '10:10'])
    expect(withoutSection([...a, ...b], a[0])).toEqual(b)
  })
})

describe('scheduleChanges', () => {
  const slot = (day, start, end, room) => [day, start, end, room]
  const saved = turma('INF01202', 'A', slot('Quarta-feira', '08:30:00', '10:10:00', 'Sala 1 - Campus: Vale'), slot('Segunda-feira', '08:30:00', '10:10:00', 'Sala 1 - Campus: Vale'))
  const grade = sectionToItems(saved, { isElective: true })
  const texts = (...turmas) => scheduleChanges(grade, turmas).map(c => c.text)

  it('finds nothing when the section is the same, whatever the order of its lessons', () => {
    expect(texts({ ...saved, schedules: [...saved.schedules].reverse() })).toEqual([])
  })

  it('reports a new time, a new room, a new professor and a section that is gone', () => {
    expect(texts(turma('INF01202', 'A', slot('Terça-feira', '10:30:00', '12:10:00', ''))))
      .toEqual(['INF01202 (turma A): o horário mudou de Seg 08:30 - 10:10 | Qua 08:30 - 10:10 para Ter 10:30 - 12:10'])
    const moved = { ...saved, schedules: saved.schedules.map(s => ({ ...s, room: 'Sala 9 - Campus: Centro' })), professor_name: 'Bia' }
    expect(texts(moved)).toEqual([
      'INF01202 (turma A): a sala mudou para Sala 9 Centro, Sala 9 Centro',
      'INF01202 (turma A): o professor mudou para Bia'
    ])
    expect(texts()).toEqual(['INF01202 (turma A): a turma não existe mais'])
  })

  it('is empty again after the section is replaced, which keeps the name and the elective mark', () => {
    const section = { ...saved, professor_name: 'Bia' }
    const updated = replaceSection(grade, grade[0], section)
    expect(scheduleChanges(updated, [section])).toEqual([])
    expect(updated.every(i => i.is_elective && i.course_name === 'INF01202')).toBe(true)
  })

  it('describes a section without times', () => expect(formatSectionTimes({})).toBe('Horário a definir'))
})

describe('hasTimeConflict', () => {
  it('sees two sections at the same time, but not two lessons in a row', () => {
    const a = items('INF01202', 'A', ['Segunda-feira', '08:30', '10:10'])
    expect(hasTimeConflict([...a, ...items('INF01203', 'A', ['Segunda-feira', '10:00', '11:00'])])).toBe(true)
    expect(hasTimeConflict([...a, ...items('INF01203', 'A', ['Segunda-feira', '10:10', '11:00'])])).toBe(false)
    expect(hasTimeConflict([...a, ...items('INF01203', 'A', ['Terça-feira', '08:30', '10:10'])])).toBe(false)
  })
})

describe('campus', () => {
  const week = items('ENG10001', 'A',
    ['Quarta-feira', '08:30', '10:10', 'Sala 2 - Campus: Centro'], ['Segunda-feira', '10:30', '12:10', 'Sala 1 - Campus: Vale'],
    ['Segunda-feira', '08:30', '10:10', 'Sala 2 - Campus: Centro'], ['Sexta-feira', '08:30', '10:10'])

  it('lists the campuses in the order of the week, each with its days', () => {
    expect(campusDays(week)).toEqual([
      { campus: 'Centro', days: ['Segunda-feira', 'Quarta-feira'] },
      { campus: 'Vale', days: ['Segunda-feira'] },
      { campus: 'Não Informado', days: ['Sexta-feira'] }
    ])
  })

  it('says where a class is, even when the Portal does not', () => {
    expect(week.map(formatPlace)).toEqual(['Câmpus Centro, Sala 2', 'Câmpus do Vale, Sala 1', 'Câmpus Centro, Sala 2', 'Câmpus não informado'])
  })

  it('has a color of the theme for every campus', () => {
    for (const campus of ['Vale', 'Centro', 'Saúde', 'Litoral Norte', 'Não Informado']) {
      expect(theme.themes.light.colors).toHaveProperty(campusColor(campus))
    }
    expect(new Set(['Vale', 'Centro', 'Saúde'].map(campusColor)).size).toBe(3)
  })
})

describe('campus gaps', () => {
  const vale = items('INF01202', 'A', ['Segunda-feira', '08:30', '10:10', 'Sala 1 - Campus: Vale'])
  const centro = start => items('ENG10001', 'A', ['Segunda-feira', start, '12:10', 'Sala 2 - Campus: Centro'])
  const unknown = items('INT00003', 'A', ['Segunda-feira', '10:30', '12:10'])

  it('flags different campuses less than 1h apart', () => {
    expect(hasInterCampusConflict([...vale, ...centro('10:30')])).toBe(true)
    expect(hasInterCampusConflict([...vale, ...centro('11:10')])).toBe(false)
    expect(hasInterCampusConflict([...vale, ...unknown])).toBe(false)
  })

  it('warns about an unknown campus next to another class', () => {
    const all = [...vale, ...unknown]
    expect(hasCampusWarning(all, unknown[0])).toBe(true)
    expect(hasCampusWarning(all, vale[0])).toBe(false)
  })
})

describe('courseColors', () => {
  const codes = (...list) => list.map(course_code => ({ course_code }))

  it('gives each course of a schedule its own color, whatever the order of the classes', () => {
    const colors = courseColors(codes('C', 'A', 'B', 'A', 'H', 'G', 'F', 'E', 'D'))
    expect(new Set(Object.values(colors)).size).toBe(8)
    expect(courseColors(codes('H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'))).toEqual(colors)
  })

  it('only uses colors that exist in the theme', () => {
    const colors = courseColors(codes(...'ABCDEFGHIJ'))
    for (const { colors: names } of Object.values(theme.themes)) {
      for (const color of Object.values(colors)) expect(names).toHaveProperty(color)
    }
  })
})

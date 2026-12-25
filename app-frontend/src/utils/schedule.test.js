import { describe, it, expect } from 'vitest'
import {
  dayIndex, formatDuration, formatRoom, hasCampusWarning, hasInterCampusConflict, layoutSchedule,
  normalizeDay, scheduleStats, sectionToItems, timeToMinutes, withoutSection
} from './schedule.js'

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

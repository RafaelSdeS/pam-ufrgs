import { describe, it, expect } from 'vitest'
import { buildScheduleIcs } from './scheduleIcs.js'

const lesson = (day_of_week, extra = {}) => ({
  course_code: 'INF01203', section_code: 'A', course_name: 'Dados, Estruturas; e mais', day_of_week,
  start_time: '08:30:00', end_time: '10:10:00', room: 'SALA DE AULA 101 - Campus: Vale', ...extra
})

describe('buildScheduleIcs', () => {
  it('starts each lesson on its first weekday of the semester and repeats until the end', () => {
    // 03/03/2027 é uma quarta-feira
    const ics = buildScheduleIcs([lesson('Quarta-feira'), lesson('Segunda-feira')], '2027-03-03', '2027-07-10')
    expect(ics).toContain('DTSTART:20270303T083000\r\nDTEND:20270303T101000')
    expect(ics).toContain('DTSTART:20270308T083000')
    expect(ics.match(/RRULE:FREQ=WEEKLY;UNTIL=20270710T235959/g)).toHaveLength(2)
    expect(ics).toMatch(/DTSTAMP:\d{8}T\d{6}Z\r\n/)
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.endsWith('\r\nEND:VCALENDAR')).toBe(true)
  })

  it('escapes the text and says the campus and the room', () => {
    const ics = buildScheduleIcs([lesson('Quarta-feira', { campus: 'Vale' })], '2027-03-03', '2027-07-10')
    expect(ics).toContain('SUMMARY:Dados\\, Estruturas\\; e mais (INF01203)')
    expect(ics).toContain('LOCATION:Câmpus do Vale\\, Sala 101\r\n')
  })

  it('returns null when no lesson falls in the period', () => {
    expect(buildScheduleIcs([lesson('Segunda-feira')], '2027-03-03', '2027-03-05')).toBe(null)
    expect(buildScheduleIcs([], '2027-03-03', '2027-07-10')).toBe(null)
  })
})

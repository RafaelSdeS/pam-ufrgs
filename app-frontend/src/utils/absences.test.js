import { describe, it, expect } from 'vitest'
import { absenceSummary } from './absences.js'

const lesson = (start_time, end_time) => ({ start_time, end_time })

describe('absenceSummary', () => {
  const twice = [lesson('08:30:00', '10:10:00'), lesson('08:30:00', '10:10:00')]

  it('allows 25% of the workload: 7 lessons of 1h40 in a 4-credit course', () => {
    expect(absenceSummary(twice, 4)).toEqual({ durations: [{ duration: 100, count: 0 }], exceeded: false, remaining: 7 })
    expect(absenceSummary(twice, 4, { 100: 7 })).toMatchObject({ exceeded: false, remaining: 0 })
    expect(absenceSummary(twice, 4, { 100: 8 })).toMatchObject({ exceeded: true, remaining: 0 })
  })

  it('counts a 3h20 lesson as two of 1h40', () => {
    expect(absenceSummary([lesson('08:30:00', '11:50:00')], 4)).toMatchObject({ remaining: 3 })
    const mixed = [lesson('08:30:00', '10:10:00'), lesson('08:30:00', '11:50:00')]
    expect(absenceSummary(mixed, 6, { 100: 1, 200: 2 })).toMatchObject({ remaining: 6 })
  })

  it('handles a course without times', () => {
    expect(absenceSummary([], 4)).toEqual({ durations: [], exceeded: false, remaining: 0 })
  })
})

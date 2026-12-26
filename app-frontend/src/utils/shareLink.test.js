import { describe, it, expect } from 'vitest'
import courses from '../data/courses.json'
import { buildShareHash, parseShareHash } from './shareLink.js'

const item = (course_code, section_code) => ({ course_code, section_code })

describe('share link', () => {
  it('goes and comes back the same, with one entry per section', () => {
    const hash = buildShareHash('ECP', '2026/2', [item('INF01202', 'A'), item('INF01202', 'A'), item('MAT01353', 'B2')])
    expect(hash).toBe('#/grade/ECP/2026-2/INF01202.A_MAT01353.B2')
    expect(parseShareHash(hash)).toEqual({
      courseCode: 'ECP', semester: '2026/2', sections: [item('INF01202', 'A'), item('MAT01353', 'B2')]
    })
  })

  it('opens a schedule of any course of the app', () => {
    Object.keys(courses).forEach(code => expect(parseShareHash(`#/grade/${code}/2026-2/INF01202.A`)?.courseCode).toBe(code))
  })

  it.each([
    '', undefined, '#/grade', '#/grade/ECP/2026-2/', '#/grade/XYZ/2026-2/INF01202.A', '#/grade/ECP/2026-3/INF01202.A',
    '#/grade/ECP/2026-2/<img src=x>', '#/grade/ECP/2026-2/INF01202.A_', '#/grade/ECP/2026-2/__proto__.A',
    `#/grade/ECP/2026-2/${Array(31).fill('INF01202.A').join('_')}`
  ])('rejects %s', hash => expect(parseShareHash(hash)).toBe(null))
})

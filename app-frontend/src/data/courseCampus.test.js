import { describe, it, expect } from 'vitest'
import { getCampusFromRoom, getCourseCampus } from './courseCampus.js'

describe('campus', () => {
  it.each([['inf01202', 'Vale'], ['ENG10001', 'Centro'], ['TCC-CIC', null], ['INT00003', null], [null, null]])(
    'of the course %s is %s', (code, campus) => expect(getCourseCampus(code)).toBe(campus))

  it.each([['Sala 101 - Campus: Vale', 'Vale'], ["Campus: Olhos d'Água ", "Olhos d'Água"], ['Sala 101', null], [undefined, null]])(
    'of the room %s is %s', (room, campus) => expect(getCampusFromRoom(room)).toBe(campus))
})

import { describe, it, expect } from 'vitest'
import academicData from './academic_data.json'
import { COURSE_DIFFICULTY, getCourseDifficulty, getDifficultyColor, getDifficultyLabel } from './courseDifficulty.js'

describe('course difficulty', () => {
  // Um nível escrito errado ("difícil") viraria "Médio" na tela, sem erro nenhum.
  it('only uses the three known levels', () => {
    const wrong = Object.entries(COURSE_DIFFICULTY).filter(([, level]) => !['facil', 'medio', 'dificil'].includes(level))
    expect(wrong).toEqual([])
  })

  it('rates every course by name, except the special topics without sections, which have no subject', () => {
    const missing = Object.keys(academicData.courses).flatMap(course => {
      const semester = academicData.turmas[course].map(t => t.semester).sort().at(-1)
      const offered = new Set(academicData.turmas[course].filter(t => t.semester === semester).map(t => t.course_code))
      return Object.values(academicData.courses[course])
        .filter(c => !COURSE_DIFFICULTY[c.code] && (offered.has(c.code) || !c.name.startsWith('TÓPICOS ESPECIAIS')))
        .map(c => c.code)
    })
    expect(missing).toEqual([])
  })

  it('ignores the case of the code, and is medium for a course not in the list', () => {
    expect(getCourseDifficulty('inf05032')).toBe('dificil')
    expect(getCourseDifficulty('XYZ00000')).toBe('medio')
  })

  it.each([['facil', 'Fácil', 'success'], ['medio', 'Médio', 'warning'], ['dificil', 'Difícil', 'error'], ['outro', 'Médio', 'warning']])(
    '%s is shown as %s, in %s', (level, label, color) => {
      expect(getDifficultyLabel(level)).toBe(label)
      expect(getDifficultyColor(level)).toBe(color)
    })
})

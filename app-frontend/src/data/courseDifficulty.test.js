import { describe, it, expect } from 'vitest'
import { COURSE_DIFFICULTY, getCourseDifficulty, getDifficultyColor, getDifficultyLabel } from './courseDifficulty.js'

describe('course difficulty', () => {
  // Um nível escrito errado ("difícil") viraria "Médio" na tela, sem erro nenhum.
  it('only uses the three known levels', () => {
    const wrong = Object.entries(COURSE_DIFFICULTY).filter(([, level]) => !['facil', 'medio', 'dificil'].includes(level))
    expect(wrong).toEqual([])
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

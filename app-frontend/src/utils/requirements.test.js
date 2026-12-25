import { describe, it, expect } from 'vitest'
import { calculateSubjectStatuses, pendingRequirements } from './requirements.js'

const subjects = [
  { id: 'A', code: 'A', credits: 4, prerequisites: [] },
  { id: 'B', code: 'B', credits: 4, prerequisites: ['A'] },
  { id: 'C', code: 'C', credits: 4, prerequisites: ['A'], min_credits_required: 8 }
]

describe('pendingRequirements', () => {
  const progress = { completed: new Set(['A']), known: new Set(['A', 'B', 'ELET1']), mandatoryCredits: 4, electiveCredits: 0 }

  it('is empty when everything is met, ignoring prerequisites from another curriculum', () => {
    expect(pendingRequirements({ prerequisites: ['A', 'OUTRO-CURSO'], min_credits_required: 4 }, progress)).toEqual([])
  })

  it('reports each kind of pending requirement, including an elective as prerequisite', () => {
    const pending = pendingRequirements({ prerequisites: ['A', 'elet1'], min_credits_required: 10, min_elective_credits_required: 2 }, progress)
    expect(pending).toEqual([
      'pré-requisito(s) pendente(s): ELET1',
      'exige 10 créditos obrigatórios cursados (você tem 4)',
      'exige 2 créditos eletivos cursados (você tem 0)'
    ])
  })
})

describe('calculateSubjectStatuses', () => {
  it('marks completed subjects as completed', () => {
    const statuses = calculateSubjectStatuses(subjects, ['A'])
    expect(statuses.A).toBe('completed')
  })

  it('makes a subject available once its prerequisite is completed', () => {
    const statuses = calculateSubjectStatuses(subjects, ['A'])
    expect(statuses.B).toBe('available')
  })

  it('blocks a subject whose prerequisite is not completed', () => {
    const statuses = calculateSubjectStatuses(subjects, [])
    expect(statuses.B).toBe('blocked')
  })

  it('blocks a subject that meets prerequisites but not the credit threshold', () => {
    const statuses = calculateSubjectStatuses(subjects, ['A'])
    expect(statuses.C).toBe('blocked')
  })

  it('unblocks once both prerequisites and credit threshold are met', () => {
    const withMore = [...subjects, { id: 'D', code: 'D', credits: 6, prerequisites: [] }]
    const statuses = calculateSubjectStatuses(withMore, ['A', 'B', 'D'])
    expect(statuses.C).toBe('available')
  })

  it('is case/whitespace-insensitive when matching completed ids', () => {
    const statuses = calculateSubjectStatuses(subjects, [' a '])
    expect(statuses.A).toBe('completed')
  })
})

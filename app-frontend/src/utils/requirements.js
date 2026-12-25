const upper = code => String(code ?? '').trim().toUpperCase()

// Regra única de elegibilidade. Devolve o que falta para cursar a disciplina; vazio = pode cursar.
// `progress` vem de dataService.getProgress(). Pré-requisito que não existe no curso (fora de
// `known`) é de outro currículo e não conta.
export function pendingRequirements(course, { completed, known, mandatoryCredits, electiveCredits }) {
  const missing = (course.prerequisites || []).map(upper).filter(code => known.has(code) && !completed.has(code))
  const minMandatory = course.min_credits_required || 0
  const minElective = course.min_elective_credits_required || 0
  return [
    missing.length > 0 && `pré-requisito(s) pendente(s): ${missing.join(', ')}`,
    mandatoryCredits < minMandatory && `exige ${minMandatory} créditos obrigatórios cursados (você tem ${mandatoryCredits})`,
    electiveCredits < minElective && `exige ${minElective} créditos eletivos cursados (você tem ${electiveCredits})`
  ].filter(Boolean)
}

// Situação de cada disciplina da matriz: { id: 'completed' | 'available' | 'blocked' }.
export function calculateSubjectStatuses(subjects, completedCodes = [], electiveCredits = 0) {
  const completed = new Set(completedCodes.map(upper))
  const isCompleted = subject => completed.has(upper(subject.code))
  const progress = {
    completed,
    known: new Set(subjects.map(s => upper(s.code))),
    mandatoryCredits: subjects.filter(isCompleted).reduce((sum, s) => sum + (s.credits || 0), 0),
    electiveCredits
  }
  return Object.fromEntries(subjects.map(s => [
    s.id,
    isCompleted(s) ? 'completed' : pendingRequirements(s, progress).length === 0 ? 'available' : 'blocked'
  ]))
}

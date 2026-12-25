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

// Semestre da matriz em que o aluno está: o que tem mais disciplinas disponíveis para ele. Uma
// disciplina atrasada sozinha não puxa para trás; no empate, vale o menor.
export function studentSemester(subjects, statuses) {
  const available = {}
  for (const s of subjects) {
    if (statuses[s.id] === 'available') available[s.semester || 1] = (available[s.semester || 1] || 0) + 1
  }
  // Object.keys devolve os semestres em ordem crescente, e o sort é estável.
  return Number(Object.keys(available).sort((a, b) => available[b] - available[a])[0] || 1)
}

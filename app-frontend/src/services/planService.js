// Operações sobre um plano de formatura: uma lista de semestres, cada um com códigos de disciplina
// ou vagas de eletiva a escolher ("ELETIVA-<créditos>").
import { dataService } from './dataService'
import { curriculumService } from './curriculumService'
import { scheduleGeneratorService } from './scheduleGeneratorService'
import { getCourseDifficulty } from '../data/courseDifficulty'
import { pendingRequirements } from '../utils/requirements'

// Créditos da vaga de eletiva; 0 se o código for de uma disciplina.
export function placeholderCredits(code) {
  return Number(/^ELETIVA-(\d+)$/.exec(code)?.[1] || 0)
}

export function resolveSubject(code, courseCode) {
  const mandatory = curriculumService.getCurriculumSubjects(courseCode).find(s => s.code === code)
  if (mandatory) return mandatory
  const credits = placeholderCredits(code)
  if (credits) return { code, name: 'Eletiva (a escolher)', credits, isElective: true, isPlaceholder: true }
  const elective = dataService.getCourseByCode(code, courseCode)
  return elective ? { ...elective, isElective: true } : { code, name: code, credits: 0 }
}

export function getSemesterCards(semesters, courseCode) {
  return semesters.map((codes, index) => {
    const subjects = codes.map(code => resolveSubject(code, courseCode))
    const countDifficulty = level => subjects.filter(s => !s.isPlaceholder && getCourseDifficulty(s.code) === level).length
    return {
      index,
      subjects,
      totalCredits: subjects.reduce((sum, s) => sum + (s.credits || 0), 0),
      difficultyCounts: { medio: countDifficulty('medio'), dificil: countDifficulty('dificil') }
    }
  })
}

export function sumPlanCredits(semesterCards) {
  const total = { mandatory: 0, elective: 0 }
  semesterCards.flatMap(card => card.subjects).forEach(s => { total[s.isElective ? 'elective' : 'mandatory'] += s.credits || 0 })
  return total
}

// Situação do aluno ao começar o semestre semIndex: o que já concluiu mais o que o plano prevê antes.
export function getProgressAt(semesters, semIndex, courseCode) {
  const planned = semesters.slice(0, semIndex).flat()
  const codes = planned.filter(code => !placeholderCredits(code))
  const progress = dataService.getProgress(courseCode, [...dataService.getCompletedCourses(), ...codes])
  progress.electiveCredits += planned.reduce((sum, code) => sum + placeholderCredits(code), 0)
  return progress
}

// Eletivas que o aluno escolheu do semestre semIndex em diante, para fixedElectives do
// predictionService: recalcular não pode apagar uma escolha.
export function getChosenElectives(semesters, semIndex, courseCode) {
  const completed = new Set(dataService.getCompletedCourses())
  return semesters.slice(semIndex).flatMap((codes, semester) => codes
    .map(code => resolveSubject(code, courseCode))
    .filter(s => s.isElective && !s.isPlaceholder && !completed.has(s.code))
    .map(s => ({ ...s, semester })))
}

// Eletivas que cabem no semestre semIndex: fora do plano, ainda não concluídas, com os requisitos
// cumpridos antes dele e que contam como crédito eletivo.
export function getElectiveCandidates(semesters, semIndex, courseCode) {
  const progress = getProgressAt(semesters, semIndex, courseCode)
  const planned = new Set(semesters.flat())
  return dataService.getElectiveCatalog(courseCode).filter(course =>
    !planned.has(course.code) &&
    !progress.completed.has(course.code) &&
    dataService.countsAsElective(course.code, courseCode) &&
    pendingRequirements(course, progress).length === 0)
}

// Cria a função (escolhidas, candidata) => motivo | null, que diz se a candidata colide com as já
// escolhidas nas turmas de hoje. Memoiza por combinação e tem orçamento próprio de tempo:
// generateRankedSchedules já se limita a 1.5s por chamada, mas montar um plano faz várias. Ao
// estourar o orçamento, libera sem checar - perde-se um adiamento, mas a tela não trava.
export function makeScheduleCheck(courseCode, budgetMs = 2000) {
  const offered = dataService.getOfferedTurmas(courseCode)
  const offeredCodes = new Set(offered.map(t => t.course_code))
  const restrictions = dataService.getRestrictions()
  const memo = new Map()
  const start = performance.now()

  return (chosen, candidate) => {
    // Sem turma conhecida hoje é neutro: senão, disciplina de oferta alternada seria adiada para sempre.
    if (!offeredCodes.has(candidate.code) || performance.now() - start > budgetMs) return null
    const chosenOffered = chosen.filter(c => offeredCodes.has(c.code))
    const key = [...chosenOffered.map(c => c.code), candidate.code].sort().join(',')
    if (!memo.has(key)) {
      const selectedCourses = [...chosenOffered, candidate]
      const selectedCodes = new Set(selectedCourses.map(c => c.code))
      const fits = scheduleGeneratorService.generateRankedSchedules({
        selectedCourses,
        restrictions,
        turmas: offered.filter(t => selectedCodes.has(t.course_code)),
        limit: 1
      }).length > 0
      memo.set(key, fits ? null : `conflita com as turmas atuais de ${chosenOffered.map(c => c.code).join(', ')}`)
    }
    return memo.get(key)
  }
}

// Troca as vagas de eletiva por eletivas reais, da primeira para a última. As preferências são as da
// Previsão de Formatura (dataService.getPlanPreferences).
export function completeElectives(semesters, courseCode, preferences = {}) {
  const conflict = preferences.avoidScheduleConflicts ? makeScheduleCheck(courseCode) : () => null
  const restricted = new Set(preferences.avoidRestrictedElectives ? dataService.getRestrictedCodes(courseCode) : [])
  const result = semesters.map(codes => [...codes])
  let found = 0
  let replaced = 0
  let blockedBySchedule = 0

  result.forEach((codes, semIndex) => {
    if (!codes.some(placeholderCredits)) return
    // Uma vez por semestre: uma eletiva não libera outra dentro do mesmo semestre, só nos seguintes.
    const candidates = getElectiveCandidates(result, semIndex, courseCode).filter(c => !restricted.has(c.code))
    const chosen = codes.filter(code => !placeholderCredits(code)).map(code => resolveSubject(code, courseCode))

    codes.forEach((code, i) => {
      const credits = placeholderCredits(code)
      if (!credits) return
      found++
      const fitting = candidates.filter(c => c.credits === credits && !chosen.includes(c))
      const pick = fitting.find(c => !conflict(chosen, c))
      if (pick) {
        codes[i] = pick.code
        chosen.push(pick)
        replaced++
      } else if (fitting.length > 0) {
        blockedBySchedule++
      }
    })
  })
  return { semesters: result, found, replaced, blockedBySchedule }
}

// Texto e cor do aviso depois de completeElectives.
export function completionMessage(found, replaced, blockedBySchedule) {
  if (found === 0) return ['Nenhuma eletiva a completar nesta previsão.', 'info']
  const note = blockedBySchedule > 0 ? ` ${blockedBySchedule} vaga(s) sem opção compatível com as turmas atuais.` : ''
  return [`${replaced} de ${found} eletiva(s) completada(s) com sucesso!${note}`, 'success']
}

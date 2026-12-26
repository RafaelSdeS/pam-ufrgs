// Operações sobre um plano de formatura: uma lista de semestres, cada um com códigos de disciplina
// ou vagas de eletiva a escolher ("ELETIVA-<créditos>").
import { dataService } from './dataService'
import { curriculumService } from './curriculumService'
import { predictionService } from './predictionService'
import { scheduleGeneratorService } from './scheduleGeneratorService'
import { getCourseDifficulty } from '../data/courseDifficulty'
import { pendingRequirements } from '../utils/requirements'

// Créditos da vaga de eletiva; 0 se o código for de uma disciplina.
export function placeholderCredits(code) {
  return Number(/^ELETIVA-(\d+)$/.exec(code)?.[1] || 0)
}

// Nome do semestre `index` de um plano que começa em `start` ("2026/2"). Previsões salvas antes de o
// início ser guardado não têm `start` e continuam numeradas.
export function semesterLabel(start, index) {
  const [, year, half] = /^(\d{4})\/([12])$/.exec(start || '') || []
  if (!year) return `${index + 1}º Semestre`
  const count = year * 2 + (half - 1) + index
  return `${Math.floor(count / 2)}/${count % 2 + 1}`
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

const getCatalogCodes = courseCode => new Set(dataService.getElectiveCatalog(courseCode).map(c => c.code))

// Eletivas que o aluno escolheu do semestre semIndex em diante, para fixedElectives do
// predictionService: recalcular não pode apagar uma escolha, a não ser que ela não conte para o curso.
export function getChosenElectives(semesters, semIndex, courseCode) {
  const completed = new Set(dataService.getCompletedCourses())
  const catalog = getCatalogCodes(courseCode)
  return semesters.slice(semIndex).flatMap((codes, semester) => codes
    .map(code => resolveSubject(code, courseCode))
    .filter(s => catalog.has(s.code) && !completed.has(s.code))
    .map(s => ({ ...s, semester })))
}

// O plano não vale mais: falta uma obrigatória pendente, ou sobra uma disciplina que já foi concluída
// ou dispensada, ou que não é da matriz do curso (a matriz muda, e o plano fica salvo).
export function isPlanStale(semesters, courseCode) {
  const { completed } = dataService.getProgress(courseCode)
  const planned = new Set(semesters.flat())
  const mandatory = curriculumService.getCurriculumSubjects(courseCode).map(s => s.code)
  const known = new Set([...mandatory, ...getCatalogCodes(courseCode)])
  return [...planned].some(code => completed.has(code) || !(known.has(code) || placeholderCredits(code))) ||
    mandatory.some(code => !completed.has(code) && !planned.has(code))
}

// Refaz o plano do semestre semIndex em diante; os anteriores ficam como estão. Sem `canAdd` (ver
// makeScheduleCheck), não olha conflito de horário.
export function regeneratePlan(semesters, semIndex, courseCode, { creditLimit, firstSemesterCreditLimit = null, preferences = {}, frozenCourses = {}, canAdd = null }) {
  const start = getProgressAt(semesters, semIndex, courseCode)
  const result = predictionService.generateGraduationPlan({
    subjects: dataService.getStudentSubjects(courseCode),
    completedCodes: [...start.completed],
    creditLimit,
    firstSemesterCreditLimit,
    electiveCreditsRemaining: curriculumService.getGraduationRequirements(courseCode).elective - start.electiveCredits,
    electiveCreditsAlreadyPlaced: start.electiveCredits,
    canAdd,
    groupByCampus: preferences.groupByCampus,
    maxHardPerSemester: preferences.limitHardSubjects ? preferences.maxHardSubjects : null,
    fixedElectives: getChosenElectives(semesters, semIndex, courseCode),
    // Para o gerador, o primeiro semestre é sempre o 0.
    frozenCourses: Object.fromEntries(Object.entries(frozenCourses).map(([code, index]) => [code, index - semIndex]))
  })
  return {
    semesters: [...semesters.slice(0, semIndex), ...result.semesters.map(sem => sem.subjects.map(s => s.code))],
    postponed: result.semesters.map(sem => sem.postponed), // a partir de semIndex
    unscheduled: result.unscheduled
  }
}

// "E se eu reprovar em X?": quantos semestres a formatura atrasa e o que fica para depois. Compara
// dois planos refeitos do mesmo jeito, com e sem a reprovação, para a diferença vir só dela e não dos
// ajustes manuais que o recálculo desfaz.
export function simulateFailure(semesters, code, courseCode, options) {
  const semIndex = semesters.findIndex(codes => codes.includes(code))
  const replan = plan => regeneratePlan(plan, semIndex + 1, courseCode, options).semesters
  const positions = plan => new Map(plan.flatMap((codes, index) => codes.map(c => [c, index])))

  const passed = replan(semesters)
  const failed = replan(semesters.map((codes, i) => i === semIndex ? codes.filter(c => c !== code) : codes))
  const failedAt = positions(failed)
  return {
    delay: Math.max(0, failed.length - passed.length),
    postponed: [...positions(passed)]
      .filter(([c, index]) => c !== code && !placeholderCredits(c) && failedAt.get(c) > index)
      .map(([c]) => resolveSubject(c, courseCode))
  }
}

// Eletivas que cabem no semestre semIndex: fora do plano, ainda não concluídas e com os requisitos
// cumpridos antes dele. Primeiro as que têm turma hoje: boa parte da matriz não tem.
export function getElectiveCandidates(semesters, semIndex, courseCode) {
  const progress = getProgressAt(semesters, semIndex, courseCode)
  const planned = new Set(semesters.flat())
  const offered = new Set(dataService.getOfferedTurmas(courseCode).map(t => t.course_code))
  return dataService.getElectiveCatalog(courseCode).filter(course =>
    !planned.has(course.code) &&
    !progress.completed.has(course.code) &&
    pendingRequirements(course, progress).length === 0)
    .sort((a, b) => offered.has(b.code) - offered.has(a.code))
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

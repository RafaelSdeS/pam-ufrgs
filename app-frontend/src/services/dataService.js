import academicData from '../data/academic_data.json'
import { curriculumService } from './curriculumService'
import { pendingRequirements } from '../utils/requirements'
import { sectionKey } from '../utils/schedule'

// Disciplinas equivalentes (mesma matéria, ofertada em modalidades diferentes) - concluir uma
// dispensa a outra. Único caso hoje: Probabilidade e Estatística presencial (MAT02219, matriz
// obrigatória) e EAD (MAT02050, aparece no catálogo como eletiva).
const EQUIVALENT_COURSE_CODES = {
  MAT02219: ['MAT02050'],
  MAT02050: ['MAT02219']
}

const withEquivalents = (codes) => [...new Set(codes.flatMap(code => {
  const upper = String(code).toUpperCase()
  return [upper, ...(EQUIVALENT_COURSE_CODES[upper] || [])]
}))]

const STORAGE_KEYS = {
  COMPLETED_COURSES: 'ufrgs_pma_completed_courses',
  DESIRED_COURSES: 'ufrgs_pma_desired_courses',
  DESIRED_COURSES_BACKUP: 'ufrgs_pma_desired_courses_backup',
  RESTRICTIONS: 'ufrgs_pma_restrictions',
  CUSTOM_TURMAS: 'ufrgs_pma_custom_turmas',
  SAVED_SCHEDULES: 'ufrgs_pma_saved_schedules',
  CREDIT_LIMIT: 'ufrgs_pma_credit_limit',
  GRADUATION_PLAN: 'ufrgs_pma_graduation_plan',
  SEMESTER_CREDIT_LIMITS: 'ufrgs_pma_semester_credit_limits',
  SAVED_GRADUATION_PLANS: 'ufrgs_pma_saved_graduation_plans',
  PLAN_PREFERENCES: 'ufrgs_pma_plan_preferences',
  FROZEN_COURSES: 'ufrgs_pma_frozen_courses',
  EXTRA_ELECTIVE_CREDITS: 'ufrgs_pma_extra_elective_credits',
  SEMESTER_DATES: 'ufrgs_pma_semester_dates',
  PLAN_START: 'ufrgs_pma_plan_start',
  ENTRY_SEMESTER: 'ufrgs_pma_entry_semester'
}

const DEFAULT_PLAN_PREFERENCES = { avoidScheduleConflicts: true, groupByCampus: false, limitHardSubjects: false, maxHardSubjects: 2, avoidRestrictedElectives: false }

// Semestre mais recente importado, por curso (CIC e ECP podem ser importados em dias diferentes).
// 'YYYY/S' ordena certo como string.
const LATEST_SEMESTER = Object.fromEntries(
  Object.entries(academicData.turmas).map(([course, turmas]) => [course, turmas.map(t => t.semester).sort().at(-1)])
)

// Período de aulas do calendário oficial da UFRGS (https://www.ufrgs.br/prograd/datas-academicas/).
// Semestre fora da lista fica sem datas até o aluno informar as dele no .ics.
const OFFICIAL_SEMESTER_DATES = {
  '2026/2': { start: '2026-08-05', end: '2026-12-23' }
}

// Prefixo de tudo que é dado do usuário no localStorage (a preferência de tema fica de fora).
const USER_DATA_PREFIX = 'ufrgs_'

const getUserDataEntries = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    .filter(k => k.startsWith(USER_DATA_PREFIX))
    .map(k => [k, localStorage.getItem(k)])

const replaceUserData = (entries) => {
  getUserDataEntries().forEach(([k]) => localStorage.removeItem(k))
  entries.forEach(([k, v]) => localStorage.setItem(k, v))
}

// Preferência de professor, turno preferido (vale para todos os dias) ou bloqueio de horário com
// todos os campos preenchidos.
const isCompleteRestriction = (r) => {
  if (r.restriction_type === 'professor_preference') return Boolean(r.course_id && r.preferred_professor)
  const hasTimes = [r.horario_inicio || r.start_time, r.horario_fim || r.end_time].every(time => /\d/.test(time))
  return hasTimes && (r.restriction_type === 'preferred_window' || Boolean(r.dia || r.day_of_week))
}

export const dataService = {
  // Vem sempre dos dados importados, nunca do localStorage: um semestre salvo no navegador
  // prenderia quem já usou o app nas turmas antigas depois da virada.
  getCurrentSemester(courseCode = null) {
    return LATEST_SEMESTER[this._courseKey(courseCode)]
  },

  exportUserData() {
    return JSON.stringify(Object.fromEntries(getUserDataEntries()), null, 2)
  },

  // Substitui os dados atuais pelos do arquivo. Valida antes de apagar e desfaz se a gravação
  // falhar no meio (ex.: cota do localStorage estourada).
  importUserData(text) {
    let entries = []
    try {
      entries = Object.entries(JSON.parse(text) ?? {})
        .filter(([k, v]) => k.startsWith(USER_DATA_PREFIX) && typeof v === 'string')
    } catch (e) {
      // JSON inválido: cai no erro abaixo
    }
    if (entries.length === 0) throw new Error('O arquivo não é um backup válido da PAM.')

    const previous = getUserDataEntries()
    try {
      replaceUserData(entries)
    } catch (e) {
      replaceUserData(previous)
      throw new Error('Não foi possível gravar o backup neste navegador. Seus dados atuais foram mantidos.')
    }
  },

  // Só as chaves da PAM: no GitHub Pages o localStorage é dividido com os outros sites do mesmo
  // usuário, e localStorage.clear() apagaria os dados deles também.
  clearUserData() {
    replaceUserData([])
  },

  // Lê uma lista ou um objeto; devolve `fallback` se não houver nada ou se estiver corrompido.
  _readJson(baseKey, fallback, courseCode = null) {
    try {
      const value = JSON.parse(this._getItemScoped(baseKey, courseCode))
      const isSameType = value && typeof value === 'object' && Array.isArray(value) === Array.isArray(fallback)
      return isSameType ? value : fallback
    } catch {
      return fallback
    }
  },

  _writeJson(baseKey, value, courseCode = null) {
    this._setItemScoped(baseKey, JSON.stringify(value), courseCode)
  },

  // Chave do curso em academic_data.json.
  _courseKey(courseCode) {
    return (courseCode || curriculumService.getSelectedCourse()).toLowerCase()
  },

  _getScopedKey(baseKey, courseCode = null) {
    const code = (courseCode || curriculumService.getSelectedCourse() || 'CIC').toUpperCase()
    return `${baseKey}_${code}`
  },

  _getItemScoped(baseKey, courseCode = null) {
    const code = (courseCode || curriculumService.getSelectedCourse() || 'CIC').toUpperCase()
    const scopedKey = `${baseKey}_${code}`
    let raw = localStorage.getItem(scopedKey)
    if (raw === null && code === 'CIC') {
      raw = localStorage.getItem(baseKey)
      if (raw !== null) {
        localStorage.setItem(scopedKey, raw)
        localStorage.removeItem(baseKey)
      }
    }
    return raw
  },

  _setItemScoped(baseKey, value, courseCode = null) {
    const scopedKey = this._getScopedKey(baseKey, courseCode)
    localStorage.setItem(scopedKey, value)
  },

  _removeItemScoped(baseKey, courseCode = null) {
    const scopedKey = this._getScopedKey(baseKey, courseCode)
    localStorage.removeItem(scopedKey)
  },

  getCoursesMap(courseCode = null) {
    return academicData.courses[this._courseKey(courseCode)]
  },

  getAllCourses(courseCode = null) {
    const map = this.getCoursesMap(courseCode)
    return Object.values(map).sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  },

  getCourseByCode(code, courseCode = null) {
    if (!code) return null
    const map = this.getCoursesMap(courseCode)
    return map[code.toUpperCase()] || null
  },

  getCourseCredits(code, courseCode = null) {
    if (!code) return 0
    const upper = String(code).toUpperCase().trim()
    const selectedCourse = courseCode || curriculumService.getSelectedCourse()
    const course = this.getCourseByCode(upper, selectedCourse)
    if (course && course.credits !== undefined) return Number(course.credits)
    const subjects = curriculumService.getCurriculumSubjects(selectedCourse)
    const subj = subjects.find(s => s.code === upper || s.id === upper)
    if (subj && subj.credits !== undefined) return Number(subj.credits)
    return 4
  },

  getScheduleTotalCredits(itemsOrCodes) {
    if (!itemsOrCodes || !Array.isArray(itemsOrCodes)) return 0
    const codes = new Set()
    itemsOrCodes.forEach(item => {
      if (typeof item === 'string') {
        codes.add(item)
      } else if (item && (item.course_code || item.course_id || item.code)) {
        codes.add(item.course_code || item.course_id || item.code)
      }
    })
    let total = 0
    codes.forEach(code => {
      total += this.getCourseCredits(code)
    })
    return total
  },

  // Só as turmas de um semestre, por padrão o atual do curso: academic_data.json guarda também os
  // que já passaram, com os mesmos códigos de turma.
  getTurmas(courseCode = null, semester = this.getCurrentSemester(courseCode)) {
    const inSemester = turmas => turmas.filter(t => t.semester === semester)
    // Turmas enviadas pelo usuário substituem as oficiais do mesmo semestre.
    const custom = inSemester(this._readJson(STORAGE_KEYS.CUSTOM_TURMAS, [], courseCode))
    return (custom.length > 0 ? custom : inSemester(academicData.turmas[this._courseKey(courseCode)]))
      .map(t => ({ ...t, schedules: Array.isArray(t.schedules) ? t.schedules : [] }))
  },

  // Turmas abertas para o curso no semestre atual (o do curso selecionado: ver getRestrictedCodes).
  getOfferedTurmas(courseCode = curriculumService.getSelectedCourse()) {
    return this.getTurmas(courseCode, this.getCurrentSemester()).filter(t =>
      curriculumService.matchesSelectedCurriculum(t.curriculums, courseCode))
  },

  // Disciplinas com turma neste semestre só para o outro currículo. Separa "sem turma cadastrada"
  // (normal para semestre futuro) de "tem turma, mas restrita" (vale conferir no Portal do Aluno).
  getRestrictedCodes(courseCode = curriculumService.getSelectedCourse()) {
    const other = curriculumService.normalizeCurriculumCode(courseCode) === 'ECP' ? 'CIC' : 'ECP'
    const own = new Set(this.getOfferedTurmas(courseCode).map(t => t.course_code))
    return new Set(this.getOfferedTurmas(other).map(t => t.course_code).filter(code => !own.has(code)))
  },

  getTurmasSourceInfo(courseCode = curriculumService.getSelectedCourse()) {
    // Upload de um semestre que já passou não é mais o que está em uso (ver getTurmas).
    const semester = this.getCurrentSemester()
    const isCustom = this._readJson(STORAGE_KEYS.CUSTOM_TURMAS, [], courseCode).some(t => t.semester === semester)
    if (isCustom) {
      const label = 'Arquivo carregado pelo usuário'
      return { isCustom, courseCode, date: label, label }
    }
    // "27/07/26 - 06:52", como aparece no portal
    const date = (academicData.last_updated_by_curriculum[courseCode] || academicData.last_updated).replace(/\s*-\s*(\d{1,2}:\d{2})/, ' às $1')
    return { isCustom, courseCode, date, label: `Turmas aferidas pelo host da página (${courseCode} - ${date})` }
  },

  getCourseObservation(courseCode) {
    if (!courseCode) return null
    const equivalentNote = this._getEquivalentCourseNote(courseCode)
    const creditsNote = this.getCourseByCode(courseCode)?.counts_as_elective === false ? 'Não conta como crédito eletivo no seu curso.' : null
    const turmas = this.getTurmas().filter(t => t.course_code === courseCode || t.course_id === courseCode)
    const obsMap = new Map()
    turmas.forEach(t => {
      if (t.observacao && typeof t.observacao === 'string' && t.observacao.trim()) {
        obsMap.set(t.section_code, t.observacao.trim())
      }
    })
    let turmaObs = null
    if (obsMap.size === 1) {
      turmaObs = Array.from(new Set(obsMap.values()))[0]
    } else if (obsMap.size > 1) {
      const lines = []
      obsMap.forEach((obs, section) => lines.push(`Turma ${section}: ${obs}`))
      turmaObs = lines.join('\n')
    }
    return [equivalentNote, creditsNote, turmaObs].filter(Boolean).join('\n\n') || null
  },

  // Nota fixa (independente das turmas importadas) para disciplinas com equivalência de
  // modalidade cadastrada em EQUIVALENT_COURSE_CODES.
  _getEquivalentCourseNote(courseCode) {
    const equivalents = EQUIVALENT_COURSE_CODES[String(courseCode).toUpperCase()]
    if (!equivalents || equivalents.length === 0) return null
    const names = equivalents.map(code => {
      const course = this.getCourseByCode(code)
      return course ? `${code} - ${course.name}` : code
    })
    return `Equivalente a: ${names.join(', ')}. Cursar uma dispensa a outra.`
  },

  getSectionObservation(courseCode, sectionCode) {
    if (!courseCode || !sectionCode) return null
    const turma = this.getTurmas().find(t => (t.course_code === courseCode || t.course_id === courseCode) && t.section_code === sectionCode)
    if (turma && turma.observacao && typeof turma.observacao === 'string' && turma.observacao.trim()) {
      return turma.observacao.trim()
    }
    return null
  },

  // Observação da turma da aula; na falta dela, a da disciplina.
  getItemObservation(item) {
    return this.getSectionObservation(item.course_code, item.section_code) || this.getCourseObservation(item.course_code)
  },

  getSectionCapacity(section, selectedCourseCode = null) {
    if (!section) return null
    if (!selectedCourseCode) {
      selectedCourseCode = curriculumService.getSelectedCourse() || 'CIC'
    }
    let secObj = section
    if (secObj.capacity_by_curriculum === undefined && secObj.capacity === undefined && (secObj.course_code || secObj.course_id) && secObj.section_code) {
      const code = secObj.course_code || secObj.course_id
      const found = this.getTurmas().find(t => (t.course_code === code || t.course_id === code) && t.section_code === secObj.section_code)
      if (found) secObj = found
    }
    if (secObj.capacity_by_curriculum && selectedCourseCode) {
      const target = curriculumService.normalizeCurriculumCode(selectedCourseCode)
      for (const [key, val] of Object.entries(secObj.capacity_by_curriculum)) {
        if (curriculumService.normalizeCurriculumCode(key) === target && val !== undefined && val !== null) {
          return val
        }
      }
    }
    return secObj.capacity !== undefined ? secObj.capacity : null
  },

  saveCustomTurmas(turmasArray) {
    this._writeJson(STORAGE_KEYS.CUSTOM_TURMAS, turmasArray)
  },

  resetToOfficialTurmas() {
    this._removeItemScoped(STORAGE_KEYS.CUSTOM_TURMAS)
  },

  getCompletedCourses() {
    return withEquivalents(this._readJson(STORAGE_KEYS.COMPLETED_COURSES, []))
  },

  saveCompletedCourses(codesArray) {
    const unique = [...new Set(codesArray.filter(Boolean).map(c => c.toUpperCase()))]
    this._writeJson(STORAGE_KEYS.COMPLETED_COURSES, unique)
    return unique
  },

  // Tira a disciplina e as equivalentes: se uma ficasse, getCompletedCourses traria a outra de volta.
  withoutCompletedCourse(codes, code) {
    const upper = code.toUpperCase()
    const removed = [upper, ...(EQUIVALENT_COURSE_CODES[upper] || [])]
    return codes.filter(c => !removed.includes(c.toUpperCase()))
  },

  toggleCompletedCourse(code) {
    const current = this.getCompletedCourses()
    const upper = code.toUpperCase()
    const exists = current.includes(upper)
    const updated = exists ? this.withoutCompletedCourse(current, upper) : [...current, upper]
    this.saveCompletedCourses(updated)
    return updated
  },

  // Créditos obrigatórios x eletivos já concluídos, para os limiares min_credits_required/
  // min_elective_credits_required (que são sobre "Créditos Obrigatórios"/"Créditos Eletivos" da
  // grade oficial - ver comentário em data/ecpCurriculum.js - não sobre créditos concluídos em geral).
  // Equivalente de uma obrigatória (MAT02050 p/ MAT02219) não soma como eletiva: getCompletedCourses
  // devolve as duas quando o aluno cursou só uma, e os créditos já entram como obrigatórios.
  getCompletedCreditsByType(courseCode = null, completedCodes = this.getCompletedCourses()) {
    const mandatoryCodes = this._getMandatoryCodes(courseCode)
    let mandatory = 0
    let elective = this.getExtraElectiveCredits(courseCode)
    new Set(completedCodes.map(code => String(code).toUpperCase())).forEach(code => {
      const credits = this.getCourseCredits(code, courseCode)
      if (mandatoryCodes.has(code)) mandatory += credits
      else if (this.countsAsElective(code, courseCode, mandatoryCodes)) elective += credits
    })
    return { mandatory, elective }
  },

  // Créditos eletivos de disciplinas que não estão no catálogo do app, informados pelo aluno.
  getExtraElectiveCredits(courseCode = null) {
    return Math.max(0, parseInt(this._getItemScoped(STORAGE_KEYS.EXTRA_ELECTIVE_CREDITS, courseCode), 10) || 0)
  },

  saveExtraElectiveCredits(credits) {
    this._setItemScoped(STORAGE_KEYS.EXTRA_ELECTIVE_CREDITS, String(Math.max(0, parseInt(credits, 10) || 0)))
  },

  // Semestre em que o aluno entrou no curso ("2023/1"), ou null se ele ainda não informou.
  getEntrySemester(courseCode = null) {
    const saved = this._getItemScoped(STORAGE_KEYS.ENTRY_SEMESTER, courseCode)
    return /^\d{4}\/[12]$/.test(saved) ? saved : null
  },

  saveEntrySemester(semester, courseCode = null) {
    this._setItemScoped(STORAGE_KEYS.ENTRY_SEMESTER, semester, courseCode)
  },

  // Obrigatórias de que o aluno está dispensado pelo semestre de ingresso. Valem como cumpridas, mas
  // não dão créditos. Se ele cursou uma delas, ela é uma concluída como as outras.
  getWaivedCourses(courseCode = null, completedCodes = this.getCompletedCourses()) {
    const entry = this.getEntrySemester(courseCode)
    if (!entry) return []
    return Object.entries(curriculumService.getEntryWaivers(courseCode || curriculumService.getSelectedCourse()))
      .filter(([code, limit]) => entry <= limit && !completedCodes.includes(code))
      .map(([code]) => code)
  },

  // A matriz que o aluno tem de cumprir: sem as dispensadas. Uma disciplina também não pode exigir mais
  // créditos do que as outras somam: o TCC da CIC exige os 166 da matriz inteira.
  getStudentSubjects(courseCode = null, completedCodes = this.getCompletedCourses()) {
    const course = courseCode || curriculumService.getSelectedCourse()
    const waived = this.getWaivedCourses(course, completedCodes)
    const subjects = curriculumService.getCurriculumSubjects(course).filter(s => !waived.includes(s.code))
    const total = subjects.reduce((sum, s) => sum + s.credits, 0)
    return subjects.map(s => ({ ...s, min_credits_required: Math.min(s.min_credits_required || 0, total - s.credits) }))
  },

  _getMandatoryCodes(courseCode = null) {
    return new Set(curriculumService.getCurriculumSubjects(courseCode || curriculumService.getSelectedCourse()).map(s => s.code))
  },

  // Fora da matriz do curso não conta. `counts_as_elective: false` marca as que o app precisa conhecer
  // mesmo assim: as de caráter "Adicional" e as que só têm turma aberta para o curso.
  countsAsElective(code, courseCode = null, mandatoryCodes = this._getMandatoryCodes(courseCode)) {
    const course = this.getCourseByCode(code, courseCode)
    return Boolean(course) && course.counts_as_elective !== false &&
      ![code, ...(EQUIVALENT_COURSE_CODES[code] || [])].some(c => mandatoryCodes.has(c))
  },

  // Situação do aluno para pendingRequirements (utils/requirements.js).
  getProgress(courseCode = null, completedCodes = this.getCompletedCourses()) {
    const { mandatory, elective } = this.getCompletedCreditsByType(courseCode, completedCodes)
    return {
      completed: new Set([...withEquivalents(completedCodes), ...this.getWaivedCourses(courseCode, completedCodes)]),
      known: new Set([...this._getMandatoryCodes(courseCode), ...Object.keys(this.getCoursesMap(courseCode))]),
      mandatoryCredits: mandatory,
      electiveCredits: elective
    }
  },

  getEligibleCourses(courseCode = curriculumService.getSelectedCourse()) {
    const progress = this.getProgress(courseCode)
    // Disciplina da matriz: requisitos vêm da grade oficial (curriculumService). O
    // academic_data.json mistura requisitos de CIC em ECP (ex.: INF01075 exigindo INF01087)
    // e só vale pras eletivas.
    const subjects = new Map(this.getStudentSubjects(courseCode).map(s => [s.code, s]))
    return this.getAllCourses(courseCode).filter(course =>
      !progress.completed.has(course.code) &&
      pendingRequirements(subjects.get(course.code) || course, progress).length === 0)
  },

  getDesiredCourses() {
    return this._readJson(STORAGE_KEYS.DESIRED_COURSES, [])
  },

  saveDesiredCourses(list) {
    this._writeJson(STORAGE_KEYS.DESIRED_COURSES, list)
  },

  // Troca temporariamente a lista de disciplinas desejadas (ex.: preview de horário de um
  // semestre futuro do plano de formatura), guardando a lista atual para poder restaurá-la depois.
  // Chamadas repetidas não sobrescrevem o backup - só a primeira, para não perder a lista original.
  previewDesiredCourses(list) {
    if (!this._getItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP)) {
      this._writeJson(STORAGE_KEYS.DESIRED_COURSES_BACKUP, this.getDesiredCourses())
    }
    this.saveDesiredCourses(list)
  },

  hasDesiredCoursesBackup() {
    return Boolean(this._getItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP))
  },

  restoreDesiredCoursesBackup() {
    if (!this.hasDesiredCoursesBackup()) return false
    this.saveDesiredCourses(this._readJson(STORAGE_KEYS.DESIRED_COURSES_BACKUP, []))
    this._removeItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP)
    return true
  },

  // Bloqueios antigos foram gravados sem tipo e com os campos em português.
  getRestrictions() {
    return this._readJson(STORAGE_KEYS.RESTRICTIONS, []).filter(isCompleteRestriction)
      .map(({ dia, horario_inicio, horario_fim, ...r }) => ({
        ...r,
        restriction_type: r.restriction_type || 'hard_block',
        day_of_week: r.day_of_week || dia,
        start_time: r.start_time || horario_inicio,
        end_time: r.end_time || horario_fim
      }))
  },

  saveRestrictions(list) {
    this._writeJson(STORAGE_KEYS.RESTRICTIONS, list.filter(isCompleteRestriction))
  },

  getSavedSchedules(courseCode = null) {
    return this._readJson(STORAGE_KEYS.SAVED_SCHEDULES, [], courseCode)
  },

  saveSavedSchedules(list, courseCode = null) {
    this._writeJson(STORAGE_KEYS.SAVED_SCHEDULES, list, courseCode)
  },

  // "Minha grade": a que o aluno marcou como a deste semestre.
  getMySchedule() {
    return this.getSavedSchedules().find(s => s.isMine && this.isFromCurrentSemester(s)) || null
  },

  // Grade salva antes de o semestre ser guardado: vale se todas as turmas dela ainda existem.
  isFromCurrentSemester(schedule) {
    if (schedule.semester) return schedule.semester === this.getCurrentSemester()
    const keys = new Set(this.getTurmas().map(sectionKey))
    return schedule.items.every(item => keys.has(sectionKey(item)))
  },

  // Início e fim do semestre atual: as datas que o aluno informou no .ics ou, sem elas, as oficiais.
  getSemesterDates() {
    const semester = this.getCurrentSemester()
    return this._readJson(STORAGE_KEYS.SEMESTER_DATES, {})[semester] || OFFICIAL_SEMESTER_DATES[semester] || {}
  },

  saveSemesterDates(dates) {
    this._writeJson(STORAGE_KEYS.SEMESTER_DATES, { [this.getCurrentSemester()]: dates })
  },

  getCreditLimit() {
    const raw = this._getItemScoped(STORAGE_KEYS.CREDIT_LIMIT)
    const n = parseInt(raw, 10)
    return Number.isFinite(n) && n > 0 ? n : 24
  },

  saveCreditLimit(limit) {
    this._setItemScoped(STORAGE_KEYS.CREDIT_LIMIT, String(limit))
  },

  getPlanPreferences() {
    return { ...DEFAULT_PLAN_PREFERENCES, ...this._readJson(STORAGE_KEYS.PLAN_PREFERENCES, {}) }
  },

  savePlanPreferences(prefs) {
    this._writeJson(STORAGE_KEYS.PLAN_PREFERENCES, prefs)
  },

  getFrozenCourses() {
    return this._readJson(STORAGE_KEYS.FROZEN_COURSES, {})
  },

  saveFrozenCourses(frozen) {
    this._writeJson(STORAGE_KEYS.FROZEN_COURSES, frozen)
  },

  getGraduationPlan() {
    return this._readJson(STORAGE_KEYS.GRADUATION_PLAN, [])
  },

  saveGraduationPlan(semesters) {
    this._writeJson(STORAGE_KEYS.GRADUATION_PLAN, semesters)
  },

  // Semestre em que a previsão começa. Nunca antes do atual, que é o padrão.
  getPlanStart() {
    const saved = this._getItemScoped(STORAGE_KEYS.PLAN_START)
    const current = this.getCurrentSemester()
    return /^\d{4}\/[12]$/.test(saved) && saved > current ? saved : current
  },

  savePlanStart(semester) {
    this._setItemScoped(STORAGE_KEYS.PLAN_START, semester)
  },

  // Mapa esparso { semIndex: limite } - só guarda os semestres com limite diferente do padrão global.
  getSemesterCreditLimits() {
    return this._readJson(STORAGE_KEYS.SEMESTER_CREDIT_LIMITS, {})
  },

  saveSemesterCreditLimits(map) {
    this._writeJson(STORAGE_KEYS.SEMESTER_CREDIT_LIMITS, map)
  },

  getSavedGraduationPlans() {
    return this._readJson(STORAGE_KEYS.SAVED_GRADUATION_PLANS, [])
  },

  saveSavedGraduationPlans(list) {
    this._writeJson(STORAGE_KEYS.SAVED_GRADUATION_PLANS, list)
  },

  getElectiveCatalog(courseCode = null) {
    const mandatoryCodes = this._getMandatoryCodes(courseCode)
    // Sem crédito é o trabalho de conclusão, nunca eletiva.
    return this.getAllCourses(courseCode).filter(c => c.credits > 0 && this.countsAsElective(c.code, courseCode, mandatoryCodes))
  },

  setElectiveSemester(code, credits, semIndex = null) {
    const semesters = (this.getGraduationPlan() || []).map(sem => [...sem])
    for (const sem of semesters) {
      const i = sem.findIndex(c => c.toUpperCase() === code.toUpperCase())
      if (i !== -1) sem.splice(i, 1)
    }
    if (semIndex !== null && semIndex !== undefined) {
      while (semesters.length <= semIndex) semesters.push([])
      const sem = semesters[semIndex]
      const placeholderIdx = sem.findIndex(c => c === `ELETIVA-${credits}`)
      if (placeholderIdx !== -1) sem[placeholderIdx] = code
      else sem.push(code)
    }
    const trimmed = semesters.filter(sem => sem.length > 0)
    this.saveGraduationPlan(trimmed)
    return trimmed
  }
}

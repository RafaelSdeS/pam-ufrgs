import academicData from '../data/academic_data.json'
import { curriculumService } from './curriculumService'
import { pendingRequirements } from '../utils/requirements'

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
  FROZEN_COURSES: 'ufrgs_pma_frozen_courses'
}

const DEFAULT_PLAN_PREFERENCES = { avoidScheduleConflicts: true, groupByCampus: false, limitHardSubjects: false, avoidRestrictedElectives: false }

// Semestre mais recente importado, por curso (CIC e ECP podem ser importados em dias diferentes).
// 'YYYY/S' ordena certo como string.
const LATEST_SEMESTER = Object.fromEntries(
  Object.entries(academicData.turmas).map(([course, turmas]) => [course, turmas.map(t => t.semester).sort().at(-1)])
)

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

export const dataService = {
  // Vem sempre dos dados importados, nunca do localStorage: um semestre salvo no navegador
  // prenderia quem já usou o app nas turmas antigas depois da virada.
  getCurrentSemester() {
    return LATEST_SEMESTER[(curriculumService.getSelectedCourse() || 'CIC').toLowerCase()]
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
    const selected = (courseCode || curriculumService.getSelectedCourse() || 'CIC').toLowerCase()
    if (!academicData.courses) return {}
    if (academicData.courses[selected]) {
      return academicData.courses[selected]
    }
    if (academicData.courses[selected.toUpperCase()]) {
      return academicData.courses[selected.toUpperCase()]
    }
    return academicData.courses || {}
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

  getTurmas(courseCode = null) {
    const selected = (courseCode || curriculumService.getSelectedCourse() || 'CIC').toLowerCase()
    let list = []
    if (academicData.turmas && !Array.isArray(academicData.turmas)) {
      list = academicData.turmas[selected] || academicData.turmas[selected.toUpperCase()] || []
    } else {
      list = academicData.turmas || []
    }
    const customStr = this._getItemScoped(STORAGE_KEYS.CUSTOM_TURMAS, courseCode)
    if (customStr) {
      try {
        const parsed = JSON.parse(customStr)
        if (Array.isArray(parsed) && parsed.length > 0) {
          const customSemesters = new Set(parsed.map(t => t.semester))
          const remainingDefault = list.filter(t => !customSemesters.has(t.semester))
          list = [...parsed, ...remainingDefault]
        }
      } catch (e) {
        console.warn('Invalid custom turmas in localStorage:', e)
      }
    }
    return list.map(t => ({
      ...t,
      schedules: Array.isArray(t.schedules) ? t.schedules : []
    }))
  },

  // Turmas do semestre atual abertas para o curso.
  getOfferedTurmas(courseCode = curriculumService.getSelectedCourse()) {
    const semester = this.getCurrentSemester()
    return this.getTurmas(courseCode).filter(t =>
      t.semester === semester && curriculumService.matchesSelectedCurriculum(t.curriculums, courseCode))
  },

  // Disciplinas com turma neste semestre só para o outro currículo. Separa "sem turma cadastrada"
  // (normal para semestre futuro) de "tem turma, mas restrita" (vale conferir no Portal do Aluno).
  getRestrictedCodes(courseCode = curriculumService.getSelectedCourse()) {
    const other = curriculumService.normalizeCurriculumCode(courseCode) === 'ECP' ? 'CIC' : 'ECP'
    const own = new Set(this.getOfferedTurmas(courseCode).map(t => t.course_code))
    return new Set(this.getOfferedTurmas(other).map(t => t.course_code).filter(code => !own.has(code)))
  },

  getTurmasSourceInfo(courseCode = null) {
    const selectedCode = courseCode || curriculumService.getSelectedCourse() || 'CIC'
    // Upload de um semestre que já passou não é mais o que está em uso (ver getTurmas).
    let isCustom = false
    try {
      isCustom = JSON.parse(this._getItemScoped(STORAGE_KEYS.CUSTOM_TURMAS, selectedCode) || '[]')
        .some(t => t.semester === this.getCurrentSemester())
    } catch (e) {
      // JSON inválido: getTurmas também ignora e usa as turmas oficiais
    }
    if (isCustom) {
      return {
        isCustom: true,
        date: 'Arquivo carregado pelo usuário',
        label: 'Arquivo carregado pelo usuário',
        courseCode: selectedCode
      }
    }
    let rawDate = null
    if (academicData.last_updated_by_curriculum && typeof academicData.last_updated_by_curriculum === 'object') {
      rawDate = academicData.last_updated_by_curriculum[selectedCode] ||
                academicData.last_updated_by_curriculum['CIC'] ||
                academicData.last_updated_by_curriculum['ECP'] ||
                academicData.last_updated_by_curriculum['GERAL']
    }
    if (!rawDate && typeof academicData.last_updated === 'object' && academicData.last_updated !== null) {
      rawDate = academicData.last_updated[selectedCode] || academicData.last_updated['CIC'] || Object.values(academicData.last_updated)[0]
    }
    if (!rawDate) {
      rawDate = academicData.last_updated || this.getCurrentSemester()
    }
    if (typeof rawDate === 'string') {
      if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(rawDate)) {
        const parts = rawDate.split(' ')
        const dateParts = parts[0].split('-')
        rawDate = `${dateParts[2]}/${dateParts[1]}/${dateParts[0]} às ${parts[1]}`
      } else {
        rawDate = rawDate.replace(/\s*-\s*(\d{1,2}:\d{2})/, ' às $1')
      }
    }
    return {
      isCustom: false,
      date: rawDate,
      courseCode: selectedCode,
      label: `Turmas aferidas pelo host da página (${selectedCode} - ${rawDate})`
    }
  },

  getCourseObservation(courseCode, semester = null) {
    if (!courseCode) return null
    const equivalentNote = this._getEquivalentCourseNote(courseCode)
    const targetSemester = semester || this.getCurrentSemester()
    const turmas = this.getTurmas().filter(t => (t.course_code === courseCode || t.course_id === courseCode) && (!semester || t.semester === targetSemester))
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
    if (equivalentNote && turmaObs) return `${equivalentNote}\n\n${turmaObs}`
    return equivalentNote || turmaObs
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

  getSectionObservation(courseCode, sectionCode, semester = null) {
    if (!courseCode || !sectionCode) return null
    const targetSemester = semester || this.getCurrentSemester()
    const turma = this.getTurmas().find(t => (t.course_code === courseCode || t.course_id === courseCode) && t.section_code === sectionCode && (!semester || t.semester === targetSemester))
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
    this._setItemScoped(STORAGE_KEYS.CUSTOM_TURMAS, JSON.stringify(turmasArray))
  },

  resetToOfficialTurmas() {
    this._removeItemScoped(STORAGE_KEYS.CUSTOM_TURMAS)
  },

  parseTurmasHtml(htmlText) {
    const parser = new DOMParser()
    const doc = parser.parseFromString(htmlText, 'text/html')
    const table = doc.querySelector('table.modelo1') || doc.querySelector('table')
    if (!table) return []

    const turmas = []
    let currentCode = null
    let currentName = null

    const rows = table.querySelectorAll('tr')
    rows.forEach((tr, index) => {
      const cells = Array.from(tr.querySelectorAll('td, th')).map(c => c.textContent.trim())
      if (cells.length < 10) return
      if (cells[0].includes('Atividades de Ensino') || cells[1].includes('Créditos')) return

      if (cells[0]) {
        const match = cells[0].match(/\(([A-Z0-9]+)\)\s*(.*)/)
        if (match) {
          currentCode = match[1].trim()
          currentName = match[2].trim().replace(/\s+-\s+[A-Z0-9/]+$/, '')
        }
      }
      if (!currentCode) return

      const sectionCode = cells[2].trim()
      if (!sectionCode) return

      const capacity = parseInt(cells[3], 10) || 10
      let scheduleRaw = cells[8] || ''
      const profRaw = cells[9] || ''

      let observacao = ''
      const obsMatch = scheduleRaw.match(/Observa[çc][ãa]o(?:es)?:\s*([\s\S]*)/i)
      if (obsMatch) {
        observacao = obsMatch[1].replace(/;$/, '').trim()
        scheduleRaw = scheduleRaw.slice(0, obsMatch.index).trim()
      }

      const schedules = []
      const chunks = scheduleRaw.split(';').map(c => c.trim()).filter(Boolean)
      const regex = /([A-Za-zçã-]+?)\s+(?:das\s+)?(\d{1,2}:\d{2})\s*(?:-|as|às|a)\s*(\d{1,2}:\d{2})/i
      for (const chunk of chunks) {
        const m = chunk.match(regex)
        if (m) {
          let day = m[1].replace(/-/g, '').trim()
          const start = m[2].length === 5 ? `${m[2]}:00` : `0${m[2]}:00`
          const end = m[3].length === 5 ? `${m[3]}:00` : `0${m[3]}:00`
          let room = chunk.slice(m[0].length).trim()
          room = room.replace(/^[-\s(]+|[)\s]+$/g, '')
          const obsRoomMatch = room.match(/Observa[çc][ãa]o(?:es)?:\s*([\s\S]*)/i)
          if (obsRoomMatch) {
            room = room.slice(0, obsRoomMatch.index).trim()
          }
          const dayMap = {
            segunda: 'Segunda-feira', terça: 'Terça-feira', terca: 'Terça-feira', tera: 'Terça-feira',
            quarta: 'Quarta-feira', quinta: 'Quinta-feira', sexta: 'Sexta-feira',
            sábado: 'Sábado', sabado: 'Sábado', sbado: 'Sábado', domingo: 'Domingo'
          }
          schedules.push({
            day_of_week: dayMap[day.toLowerCase()] || day,
            start_time: start,
            end_time: end,
            room: room
          })
        }
      }

      turmas.push({
        id: `html-${index}`,
        course_code: currentCode,
        course_name: currentName,
        section_code: sectionCode,
        semester: this.getCurrentSemester(),
        capacity: capacity,
        observacao: observacao,
        professor_name: profRaw.replace(/\n+/g, ' ').trim(),
        schedules: schedules
      })
    })

    return turmas
  },
  getCompletedCourses() {
    const raw = this._getItemScoped(STORAGE_KEYS.COMPLETED_COURSES)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? withEquivalents(parsed) : []
    } catch (e) {
      return []
    }
  },

  saveCompletedCourses(codesArray) {
    const unique = [...new Set(codesArray.filter(Boolean).map(c => c.toUpperCase()))]
    this._setItemScoped(STORAGE_KEYS.COMPLETED_COURSES, JSON.stringify(unique))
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
  // grade oficial - ver comentário em curriculumService.js - não sobre créditos concluídos em geral).
  // Equivalente de uma obrigatória (MAT02050 p/ MAT02219) não soma como eletiva: getCompletedCourses
  // devolve as duas quando o aluno cursou só uma, e os créditos já entram como obrigatórios.
  getCompletedCreditsByType(courseCode = null, completedCodes = this.getCompletedCourses()) {
    const mandatoryCodes = this._getMandatoryCodes(courseCode)
    let mandatory = 0
    let elective = 0
    new Set(completedCodes.map(code => String(code).toUpperCase())).forEach(code => {
      const credits = this.getCourseCredits(code, courseCode)
      if (mandatoryCodes.has(code)) mandatory += credits
      else if (this.countsAsElective(code, courseCode, mandatoryCodes)) elective += credits
    })
    return { mandatory, elective }
  },

  _getMandatoryCodes(courseCode = null) {
    return new Set(curriculumService.getCurriculumSubjects(courseCode || curriculumService.getSelectedCourse()).map(s => s.code))
  },

  countsAsElective(code, courseCode = null, mandatoryCodes = this._getMandatoryCodes(courseCode)) {
    return ![code, ...(EQUIVALENT_COURSE_CODES[code] || [])].some(c => mandatoryCodes.has(c))
  },

  // Situação do aluno para pendingRequirements (utils/requirements.js).
  getProgress(courseCode = null, completedCodes = this.getCompletedCourses()) {
    const { mandatory, elective } = this.getCompletedCreditsByType(courseCode, completedCodes)
    return {
      completed: new Set(withEquivalents(completedCodes)),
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
    const subjects = new Map(curriculumService.getCurriculumSubjects(courseCode).map(s => [s.code, s]))
    return this.getAllCourses(courseCode).filter(course =>
      !progress.completed.has(course.code) &&
      pendingRequirements(subjects.get(course.code) || course, progress).length === 0)
  },

  getDesiredCourses() {
    const raw = this._getItemScoped(STORAGE_KEYS.DESIRED_COURSES)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch (e) {
      return []
    }
  },

  saveDesiredCourses(list) {
    this._setItemScoped(STORAGE_KEYS.DESIRED_COURSES, JSON.stringify(list))
  },

  // Troca temporariamente a lista de disciplinas desejadas (ex.: preview de horário de um
  // semestre futuro do plano de formatura), guardando a lista atual para poder restaurá-la depois.
  // Chamadas repetidas não sobrescrevem o backup - só a primeira, para não perder a lista original.
  previewDesiredCourses(list) {
    if (!this._getItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP)) {
      this._setItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP, JSON.stringify(this.getDesiredCourses()))
    }
    this.saveDesiredCourses(list)
  },

  hasDesiredCoursesBackup() {
    return Boolean(this._getItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP))
  },

  restoreDesiredCoursesBackup() {
    const raw = this._getItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP)
    if (!raw) return false
    try {
      const parsed = JSON.parse(raw)
      this.saveDesiredCourses(Array.isArray(parsed) ? parsed : [])
    } catch (e) {
      this.saveDesiredCourses([])
    }
    this._setItemScoped(STORAGE_KEYS.DESIRED_COURSES_BACKUP, '')
    return true
  },

  getRestrictions() {
    const raw = this._getItemScoped(STORAGE_KEYS.RESTRICTIONS)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed)
        ? parsed.filter(r => {
            if (r.restriction_type === 'professor_preference') return Boolean(r.course_id && r.preferred_professor)
            const day = r.dia || r.day_of_week
            const start = r.horario_inicio || r.start_time
            const end = r.horario_fim || r.end_time
            return Boolean(day && start && end && start !== ':' && end !== ':' && start !== 'das :' && end !== 'as :')
          })
        : []
    } catch (e) {
      return []
    }
  },

  saveRestrictions(list) {
    const validList = Array.isArray(list)
      ? list.filter(r => {
          if (r.restriction_type === 'professor_preference') return Boolean(r.course_id && r.preferred_professor)
          const day = r.dia || r.day_of_week
          const start = r.horario_inicio || r.start_time
          const end = r.horario_fim || r.end_time
          return Boolean(day && start && end && start !== ':' && end !== ':' && start !== 'das :' && end !== 'as :')
        })
      : []
    this._setItemScoped(STORAGE_KEYS.RESTRICTIONS, JSON.stringify(validList))
  },
  getSavedSchedules() {
    const raw = this._getItemScoped(STORAGE_KEYS.SAVED_SCHEDULES)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch (e) {
      return []
    }
  },

  saveSavedSchedules(list) {
    this._setItemScoped(STORAGE_KEYS.SAVED_SCHEDULES, JSON.stringify(list))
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
    const raw = this._getItemScoped(STORAGE_KEYS.PLAN_PREFERENCES)
    if (!raw) return { ...DEFAULT_PLAN_PREFERENCES }
    try {
      const parsed = JSON.parse(raw)
      return { ...DEFAULT_PLAN_PREFERENCES, ...(parsed && typeof parsed === 'object' ? parsed : {}) }
    } catch (e) {
      return { ...DEFAULT_PLAN_PREFERENCES }
    }
  },

  savePlanPreferences(prefs) {
    this._setItemScoped(STORAGE_KEYS.PLAN_PREFERENCES, JSON.stringify(prefs))
  },

  getFrozenCourses() {
    const raw = this._getItemScoped(STORAGE_KEYS.FROZEN_COURSES)
    if (!raw) return {}
    try {
      const parsed = JSON.parse(raw)
      return (parsed && typeof parsed === 'object') ? parsed : {}
    } catch (e) {
      return {}
    }
  },

  saveFrozenCourses(frozen) {
    this._setItemScoped(STORAGE_KEYS.FROZEN_COURSES, JSON.stringify(frozen))
  },

  getGraduationPlan() {
    const raw = this._getItemScoped(STORAGE_KEYS.GRADUATION_PLAN)
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : null
    } catch (e) {
      return null
    }
  },

  saveGraduationPlan(semesters) {
    this._setItemScoped(STORAGE_KEYS.GRADUATION_PLAN, JSON.stringify(semesters))
  },

  // Mapa esparso { semIndex: limite } - só guarda os semestres com limite diferente do padrão global.
  getSemesterCreditLimits() {
    const raw = this._getItemScoped(STORAGE_KEYS.SEMESTER_CREDIT_LIMITS)
    if (!raw) return {}
    try {
      const parsed = JSON.parse(raw)
      return (parsed && typeof parsed === 'object') ? parsed : {}
    } catch (e) {
      return {}
    }
  },

  saveSemesterCreditLimits(map) {
    this._setItemScoped(STORAGE_KEYS.SEMESTER_CREDIT_LIMITS, JSON.stringify(map))
  },

  getSavedGraduationPlans() {
    const raw = this._getItemScoped(STORAGE_KEYS.SAVED_GRADUATION_PLANS)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch (e) {
      return []
    }
  },

  saveSavedGraduationPlans(list) {
    this._setItemScoped(STORAGE_KEYS.SAVED_GRADUATION_PLANS, JSON.stringify(list))
  },

  getElectiveCatalog(courseCode = null) {
    const mandatoryCodes = this._getMandatoryCodes(courseCode)
    // Sem crédito são os trabalhos de conclusão (o do outro curso inclusive), nunca eletivas.
    return this.getAllCourses(courseCode).filter(c => c.credits > 0 && !mandatoryCodes.has(c.code))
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

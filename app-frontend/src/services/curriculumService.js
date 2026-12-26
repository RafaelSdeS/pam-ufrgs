import { ref } from 'vue'
import courses from '../data/courses.json'

const currentCourseRef = ref(localStorage.getItem('ufrgs_selected_course') || 'CIC')

// data/courses.json é a lista de cursos do app. A matriz de cada um fica em data/curriculums/<curso>.json:
// créditos exigidos, disciplinas obrigatórias e, em `entry_waivers`, as obrigatórias de que está
// dispensado quem entrou no curso até o semestre indicado.
const curriculums = Object.fromEntries(
  Object.entries(import.meta.glob('../data/curriculums/*.json', { eager: true, import: 'default' }))
    .map(([path, data]) => [path.match(/(\w+)\.json$/)[1].toUpperCase(), data])
)

const withoutAccents = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

export const curriculumService = {
  selectedCourseRef: currentCourseRef,

  getCoursesList() {
    return Object.entries(courses).map(([code, { name }]) => ({ code, name: `${name} (${code})` }))
  },

  // O que courses.json diz do curso; CIC se ele não existe no app.
  getCourseInfo(courseCode) {
    return courses[this.normalizeCurriculumCode(courseCode)] || courses.CIC
  },

  // Sem a sigla: "Engenharia de Computação".
  getCourseName(courseCode) {
    return courses[this.normalizeCurriculumCode(courseCode)]?.name || courseCode
  },

  getSelectedCourse() {
    return currentCourseRef.value
  },

  setSelectedCourse(courseCode) {
    localStorage.setItem('ufrgs_selected_course', courseCode)
    currentCourseRef.value = courseCode
  },

  _getCurriculum(courseCode) {
    return curriculums[this.normalizeCurriculumCode(courseCode)] || curriculums.CIC
  },

  getCurriculumSubjects(courseCode) {
    return this._getCurriculum(courseCode).subjects.map(s => ({
      min_credits_required: 0, min_elective_credits_required: 0, ...s, id: s.code
    }))
  },

  // As outras disciplinas que cumprem a mesma exigência do curso (`equivalents` em courses.json, com a
  // da matriz primeiro): Probabilidade presencial ou EAD, por exemplo. Concluir uma dispensa as outras.
  getEquivalentCourses(code, courseCode = this.getSelectedCourse()) {
    const group = this.getCourseInfo(courseCode).equivalents.find(codes => codes.includes(code)) || []
    return group.filter(c => c !== code)
  },

  // A obrigatória que a disciplina cumpre, ela mesma ou uma equivalente. Sem nenhuma, é eletiva.
  getMandatorySubject(code, courseCode = this.getSelectedCourse()) {
    const codes = [code, ...this.getEquivalentCourses(code, courseCode)]
    return this._getCurriculum(courseCode).subjects.find(s => codes.includes(s.code))
  },

  // Grades salvas antigas não têm is_elective; nesse caso vale a matriz do curso selecionado.
  isElectiveItem(item) {
    if (item.is_elective !== undefined) return Boolean(item.is_elective)
    return !this.getMandatorySubject(item.course_code)
  },

  getGraduationRequirements(courseCode) {
    return this._getCurriculum(courseCode).requirements
  },

  getEntryWaivers(courseCode) {
    return this._getCurriculum(courseCode).entry_waivers
  },

  normalizeCurriculumCode(code) {
    if (!code) return ''
    const c = withoutAccents(String(code).toUpperCase().trim())
    const found = Object.entries(courses).find(([key, { name, aliases }]) =>
      [key, withoutAccents(name.toUpperCase()), ...aliases].includes(c))
    return found ? found[0] : c
  },

  matchesSelectedCurriculum(curriculumsList, selectedCourseCode) {
    if (!curriculumsList || !Array.isArray(curriculumsList) || curriculumsList.length === 0) {
      return true
    }
    const target = this.normalizeCurriculumCode(selectedCourseCode)
    return curriculumsList.some(c => this.normalizeCurriculumCode(c) === target)
  }
}

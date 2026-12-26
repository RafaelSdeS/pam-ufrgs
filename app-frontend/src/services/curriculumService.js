import { ref } from 'vue'
import ufrgsData from '../data/ufrgs_data.json'
import { ecpSubjects } from '../data/ecpCurriculum'

const currentCourseRef = ref(localStorage.getItem('ufrgs_selected_course') || 'CIC')

// Fonte: https://www.ufrgs.br/site/ensino/graduacao/{ciencia-da-computacao,engenharia-de-computacao}/
// (aba "Grade Curricular" -> "Dados Currículo")
const graduationRequirements = {
  CIC: { mandatory: 166, elective: 16, complementary: 6 },
  ECP: { mandatory: 148, elective: 46, complementary: 6 }
}

// Obrigatórias de que está dispensado quem entrou no curso até o semestre indicado. Fonte: tabela
// "Liberações" do relatório oficial da matriz ("Ingresso até 2023/2"). Falta de propósito INF05008,
// que só dispensa quem entrou até 2005/2. A ECP não tem dispensa por ingresso.
const entryWaivers = {
  CIC: {
    INF01088: '2025/2',
    INF99003: '2024/1',
    INF01008: '2023/2',
    INF01017: '2023/2',
    INF01045: '2023/1',
    INF01100: '2023/1',
    INF99004: '2022/2'
  }
}

export const curriculumService = {
  selectedCourseRef: currentCourseRef,

  getCoursesList() {
    return [
      { code: 'CIC', name: 'Ciência da Computação (CIC)' },
      { code: 'ECP', name: 'Engenharia de Computação (ECP)' }
    ]
  },

  // Sem a sigla: "Engenharia de Computação".
  getCourseName(courseCode) {
    const code = this.normalizeCurriculumCode(courseCode)
    return this.getCoursesList().find(c => c.code === code)?.name.replace(/ \(.*\)$/, '') || courseCode
  },

  getSelectedCourse() {
    return currentCourseRef.value
  },

  setSelectedCourse(courseCode) {
    localStorage.setItem('ufrgs_selected_course', courseCode)
    currentCourseRef.value = courseCode
  },

  getCurriculumSubjects(courseCode) {
    if (courseCode === 'ECP') {
      return ecpSubjects.map(item => ({
        id: item.code,
        code: item.code,
        name: item.name,
        semester: item.semester,
        carga_horaria: item.credits * 15,
        credits: item.credits,
        prerequisites: item.prerequisites,
        min_credits_required: item.min_credits_required || 0,
        min_elective_credits_required: item.min_elective_credits_required || 0
      }))
    }

    // Default: Ciência da Computação (CIC)
    const list = []
    if (ufrgsData && ufrgsData.curriculum) {
      ufrgsData.curriculum.forEach(item => {
        const semesterNum = parseInt(item.etapa.replace(/\D/g, '')) || 1
        const creditReq = (item.pre_requisitos || []).find(pre => pre.startsWith('Créditos'))
        const minCreditsRequired = creditReq ? (parseInt(creditReq.split(' - ')[1]) || 0) : 0
        const prereqCodes = (item.pre_requisitos || [])
          .filter(pre => !pre.startsWith('Créditos'))
          .map(pre => pre.split(' - ')[0].trim())

        const code = item.codigo === "" ? "TCC" : item.codigo
        list.push({
          id: code,
          code: code,
          name: item.nome,
          semester: semesterNum,
          carga_horaria: parseInt(item.carga_horaria) || (parseInt(item.creditos) * 15),
          credits: parseInt(item.creditos),
          prerequisites: prereqCodes,
          min_credits_required: minCreditsRequired
        })
      })
    }
    return list
  },

  // Grades salvas antigas não têm is_elective; nesse caso vale a matriz do curso selecionado.
  isElectiveItem(item) {
    if (item.is_elective !== undefined) return Boolean(item.is_elective)
    return !this.getCurriculumSubjects(this.getSelectedCourse()).some(s => s.code === item.course_code)
  },

  getGraduationRequirements(courseCode) {
    const key = this.normalizeCurriculumCode(courseCode) || 'CIC'
    return graduationRequirements[key] || graduationRequirements.CIC
  },

  getEntryWaivers(courseCode) {
    return entryWaivers[this.normalizeCurriculumCode(courseCode)] || {}
  },

  normalizeCurriculumCode(code) {
    if (!code) return ''
    const c = String(code).toUpperCase().trim()
    if (c === 'CIC' || c === 'CC' || c === 'CIC-UFRGS' || c === 'CIÊNCIA DA COMPUTAÇÃO' || c === 'CIENCIA DA COMPUTACAO') return 'CIC'
    if (c === 'ECP' || c === 'EC' || c === 'ENG_COMP' || c === 'ENGCOMP' || c === 'ENGENHARIA DE COMPUTAÇÃO' || c === 'ENGENHARIA DE COMPUTACAO' || c === 'ENG') return 'ECP'
    return c
  },

  matchesSelectedCurriculum(curriculumsList, selectedCourseCode) {
    if (!curriculumsList || !Array.isArray(curriculumsList) || curriculumsList.length === 0) {
      return true
    }
    const target = this.normalizeCurriculumCode(selectedCourseCode)
    return curriculumsList.some(c => this.normalizeCurriculumCode(c) === target)
  }
}

// Opções de grade das disciplinas escolhidas, com os filtros do resultado. A tela de escolha conta as
// opções enquanto o aluno marca as disciplinas; a de grades geradas mostra as mesmas.
import { reactive } from 'vue'
import { hasInterCampusConflict, sectionToItems } from '../utils/schedule'
import { curriculumService } from './curriculumService'
import { dataService } from './dataService'
import { scheduleGeneratorService } from './scheduleGeneratorService'

export const MAX_OPTIONS = 200

export const createFilters = () => ({
  fixedSections: {}, // { código da disciplina: turma }
  avoidTightCampus: true,
  sortBy: 'score'
})
// Ficam fora da página para "Voltar" não perder as turmas fixadas.
export const pageFilters = reactive(createFilters())

const hasSection = (option, [courseCode, sectionCode]) =>
  option.items.some(item => item.course_code === courseCode && item.section_code === sectionCode)

export const scheduleOptionsService = {
  // Sem opções, diz por quê: `conflictReasons`, `unavailableReasons` e `restrictedReasons`.
  generate(selectedCourses = dataService.getDesiredCourses(), restrictions = dataService.getRestrictions()) {
    const result = { options: [], conflictReasons: [], unavailableReasons: [], restrictedReasons: [] }
    if (selectedCourses.length === 0) return result

    const turmas = dataService.getOfferedTurmas()
    const raw = scheduleGeneratorService.generateWithOptionals({ selectedCourses, restrictions, turmas, limit: MAX_OPTIONS })
    if (raw.length === 0) {
      // Opcional não impede nada: o problema está nas essenciais.
      const essential = selectedCourses.filter(c => !c.optional)
      return { ...result, ...scheduleGeneratorService.diagnoseConflicts(essential.length ? essential : selectedCourses, turmas, restrictions, dataService.getRestrictedCodes()) }
    }

    const mandatoryCodes = new Set(curriculumService.getCurriculumSubjects(curriculumService.getSelectedCourse()).map(s => s.code))
    result.options = raw.map(option => ({
      score: option.score,
      skipped: option.skipped,
      items: option.schedule.flatMap(section => sectionToItems(section, {
        courseName: section.course_name || dataService.getCourseByCode(section.course_code)?.name,
        isElective: !mandatoryCodes.has(section.course_code)
      }))
    }))
    return result
  },

  // Turmas fixadas que valem para estas opções. As de uma disciplina desmarcada ficam guardadas, sem efeito.
  activePins(options, { fixedSections }) {
    return Object.fromEntries(Object.entries(fixedSections).filter(pin => options.some(option => hasSection(option, pin))))
  },

  filter(options, filters) {
    const pins = Object.entries(this.activePins(options, filters))
    return options.filter(option =>
      pins.every(pin => hasSection(option, pin)) &&
      !(filters.avoidTightCampus && hasInterCampusConflict(option.items)))
  }
}

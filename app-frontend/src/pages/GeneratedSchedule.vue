<script setup>
import { onMounted, ref, computed, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { dataService } from '../services/dataService'
import { scheduleGeneratorService } from '../services/scheduleGeneratorService'
import { curriculumService } from '../services/curriculumService'
import { showSnackbar } from '../composables/useSnackbar'
import { countCourses, courseColors, formatDuration, hasInterCampusConflict, layoutSchedule, scheduleStats, sectionToItems, uniqueSections, withoutSection } from '../utils/schedule'
import { printSchedule } from '../utils/schedulePdf'
import ElectiveSuggestionsModal from '../components/ElectiveSuggestionsModal.vue'
import IcsDialog from '../components/IcsDialog.vue'
import ScheduleCalendar from '../components/ScheduleCalendar.vue'
import ScheduleThumb from '../components/ScheduleThumb.vue'

const { mobile } = useDisplay()

// Modo e dia continuam ao trocar de opção; sem modo escolhido, o calendário decide pela tela.
const scheduleViewMode = ref()
const selectedTimelineDay = ref(1)

const emit = defineEmits(['back'])

const allScheduleOptions = ref([])
const fixedSections = ref({})
const filterInterCampus = ref(true)
const loading = ref(false)
const error = ref('')
const conflictReasons = ref([])
const unavailableReasons = ref([])
const restrictedReasons = ref([])

const SORT_OPTIONS = [
  { title: 'Recomendadas', value: 'score' },
  { title: 'Menos dias de aula', value: 'days', compare: (a, b) => a.activeDays - b.activeDays },
  { title: 'Menos janelas', value: 'gaps', compare: (a, b) => a.gapMinutes - b.gapMinutes },
  { title: 'Começa mais tarde', value: 'start', compare: (a, b) => b.earliestStart - a.earliestStart }
]
const sortBy = ref('score')

const filteredOptions = computed(() => {
  const fixedEntries = Object.entries(fixedSections.value || {})
  let list = allScheduleOptions.value || []

  if (fixedEntries.length > 0) {
    list = list.filter(option => {
      return fixedEntries.every(([courseCode, secCode]) => {
        return option.items?.some(it => it.course_code === courseCode && it.section_code === secCode)
      })
    })
  }

  if (filterInterCampus.value) {
    list = list.filter(option => !hasInterCampusConflict(option.items))
  }

  return list
})

// Empate mantém a ordem recomendada: o sort é estável.
const scheduleOptions = computed(() => {
  const compare = SORT_OPTIONS.find(o => o.value === sortBy.value).compare
  if (!compare) return filteredOptions.value
  const stats = new Map(filteredOptions.value.map(option => [option, scheduleStats(option.items)]))
  return [...filteredOptions.value].sort((a, b) => compare(stats.get(a), stats.get(b)))
})

// Uma opção aberta por vez. Ela continua aberta quando um filtro muda, se ainda estiver na lista.
const chosenOption = ref(null)
const currentOption = computed(() => scheduleOptions.value.includes(chosenOption.value) ? chosenOption.value : scheduleOptions.value[0])
const currentIndex = computed(() => scheduleOptions.value.indexOf(currentOption.value))
watch(currentOption, (option) => { if (option) chosenOption.value = option })

const optionsListRef = ref(null)
watch(sortBy, () => {
  chosenOption.value = null
  optionsListRef.value?.scrollTo(0, 0)
})

// Cores e escala saem de todas as opções juntas, para dar para comparar uma com a outra.
const allItems = computed(() => allScheduleOptions.value.flatMap(option => option.items))
const colors = computed(() => courseColors(allItems.value))
const thumbScale = computed(() => layoutSchedule(allItems.value))
const thumbs = computed(() => scheduleOptions.value.map(option => {
  const { activeDays, gapMinutes, earliestStart } = scheduleStats(option.items)
  return {
    option,
    days: `${activeDays} dia(s)${earliestStart === null ? '' : `, desde ${formatDuration(earliestStart)}`}`,
    gaps: gapMinutes ? `${formatDuration(gapMinutes)} de janelas` : 'Sem janelas',
    // Muitas opções têm o mesmo horário e só mudam a turma: sem isto, pareceriam repetidas.
    sections: uniqueSections(option.items)
  }
}))

const statsLabels = (items) => {
  const { activeDays, freeDays, gapMinutes, earliestStart } = scheduleStats(items)
  return [
    { icon: 'mdi-calendar-week', text: `${activeDays} dia(s) de aula` },
    freeDays.length > 0 && { icon: 'mdi-beach', text: `Livre: ${freeDays.map(day => day.replace('-feira', '').toLowerCase()).join(', ')}` },
    { icon: 'mdi-timer-sand', text: gapMinutes ? `${formatDuration(gapMinutes)} de janelas por semana` : 'Sem janelas' },
    earliestStart !== null && { icon: 'mdi-weather-sunset-up', text: `Começa às ${formatDuration(earliestStart)}` }
  ].filter(Boolean)
}

const availableCoursesInSchedules = computed(() => {
  const map = {}
  ;(allScheduleOptions.value || []).forEach(opt => {
    if (!opt || !opt.items) return
    opt.items.forEach(it => {
      if (!map[it.course_code]) {
        map[it.course_code] = {
          code: it.course_code,
          name: it.course_name
        }
      }
    })
  })
  return Object.values(map).sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code))
})

const getAvailableSectionsForCourse = (courseCode) => {
  const sectionsMap = {}
  ;(allScheduleOptions.value || []).forEach(opt => {
    if (!opt || !opt.items) return
    opt.items.forEach(it => {
      if (it.course_code === courseCode) {
        sectionsMap[it.section_code] = {
          section_code: it.section_code,
          professor_name: it.professor_name || 'Prof. Não informado',
          capacity: it.capacity,
          capacity_by_curriculum: it.capacity_by_curriculum
        }
      }
    })
  })
  return Object.values(sectionsMap).sort((a, b) => a.section_code.localeCompare(b.section_code))
}

const setFixedSection = (courseCode, sectionCode) => {
  if (!sectionCode) {
    delete fixedSections.value[courseCode]
  } else {
    fixedSections.value[courseCode] = sectionCode
  }
}

const hasFixedSections = computed(() => Object.keys(fixedSections.value).length > 0)

const clearFixedSections = () => {
  fixedSections.value = {}
}

const togglePinSection = (courseCode, sectionCode) => {
  if (fixedSections.value[courseCode] === sectionCode) {
    delete fixedSections.value[courseCode]
  } else {
    fixedSections.value[courseCode] = sectionCode
  }
}

const loadSchedules = async () => {
  loading.value = true
  error.value = ''
  conflictReasons.value = []
  unavailableReasons.value = []
  restrictedReasons.value = []
  compareSelection.value = []

  try {
    const selectedCourses = dataService.getDesiredCourses()
    const restrictions = dataService.getRestrictions()
    const mandatoryCodes = new Set(curriculumService.getCurriculumSubjects(curriculumService.getSelectedCourse()).map(s => s.code))
    const turmas = dataService.getOfferedTurmas()
    // Cede o main thread antes da busca síncrona pesada, senão a barra de loading
    // nunca chega a pintar na tela (fica tudo travado até o resultado sair).
    await new Promise(resolve => setTimeout(resolve, 0))

    const raw = scheduleGeneratorService.generateWithOptionals({
      selectedCourses,
      restrictions,
      turmas,
      limit: 200
    })
    if (raw.length === 0) {
      // Opcional não impede nada: o problema está nas essenciais.
      const essential = selectedCourses.filter(c => !c.optional)
      const diag = scheduleGeneratorService.diagnoseConflicts(essential.length ? essential : selectedCourses, turmas, restrictions, dataService.getRestrictedCodes())
      conflictReasons.value = diag.conflictReasons
      unavailableReasons.value = diag.unavailableReasons
      restrictedReasons.value = diag.restrictedReasons
    }
    allScheduleOptions.value = raw.map(option => ({
      score: option.score,
      skipped: option.skipped,
      items: option.schedule.flatMap(section => sectionToItems(section, {
        courseName: section.course_name || dataService.getCourseByCode(section.course_code)?.name,
        isElective: !mandatoryCodes.has(section.course_code)
      }))
    }))
  } catch (err) {
    console.error('Erro ao gerar grades:', err)
    const detalhe = err?.response?.data || err?.message || String(err)
    error.value = typeof detalhe === 'string' ? detalhe : JSON.stringify(detalhe)
    allScheduleOptions.value = []
  } finally {
    loading.value = false
  }
}

const electivesModalRef = ref(null)

const saveScheduleOption = (gradeObj, scheduleIndex) => {
  const count = countCourses(gradeObj.items)
  const name = `Grade #${scheduleIndex + 1} (${count} disciplina${count === 1 ? '' : 's'}) - ${new Date().toLocaleDateString('pt-BR')}`
  dataService.saveSavedSchedules([...dataService.getSavedSchedules(), {
    id: Date.now() + Math.random(),
    name,
    createdAt: new Date().toISOString(),
    semester: dataService.getCurrentSemester(),
    items: gradeObj.items,
    score: gradeObj.score
  }])
  showSnackbar(`Grade "${name}" salva com sucesso em 'Grades Salvas'!`, 'success')
}

const onAddElectiveSection = ({ gradeObj, section, course }) => {
  gradeObj.items.push(...sectionToItems(section, { courseName: course.name, isElective: true }))
  showSnackbar(`Eletiva "${course.code} - ${course.name}" adicionada à grade!`, 'success')
}

const removeElectiveFromSchedule = (gradeObj, item) => {
  gradeObj.items = withoutSection(gradeObj.items, item)
  showSnackbar(`Eletiva "${item.course_code} - ${item.course_name}" removida da grade.`, 'success')
}

const icsDialogRef = ref(null)

const compareSelection = ref([]) // até 2 gradeObj selecionados para comparação lado a lado
const compareDialogOpen = ref(false)

const isSelectedForCompare = (gradeObj) => compareSelection.value.includes(gradeObj)

function toggleCompareSelection(gradeObj) {
  if (isSelectedForCompare(gradeObj)) {
    compareSelection.value = compareSelection.value.filter(g => g !== gradeObj)
  } else if (compareSelection.value.length < 2) {
    compareSelection.value = [...compareSelection.value, gradeObj]
  }
}

onMounted(() => {
  loadSchedules()
})
</script>

<template>
  <v-container fluid class="pa-0">
    <v-card class="mx-auto rounded-xl shadow-premium overflow-visible" elevation="2">
      <v-card-title class="text-headline-large font-weight-bold pa-6 d-flex align-center justify-space-between border-bottom">
        <div class="d-flex align-center ga-3">
          <v-icon icon="mdi-calendar-multiple-check" color="primary" size="x-large"></v-icon>
          <h1 class="text-headline-large font-weight-bold">Grades de Horários Geradas</h1>
        </div>
        <v-btn color="primary" variant="outlined" class="rounded-lg" @click="emit('back')">
          Voltar
        </v-btn>
      </v-card-title>

      <v-card-text class="pa-6">
        <v-alert v-if="error" type="error" variant="tonal" class="mb-4 rounded-lg">
          <div>{{ error }}</div>
          <v-btn color="error" variant="flat" class="mt-3 rounded-lg" @click="loadSchedules">Tentar novamente</v-btn>
        </v-alert>

        <v-progress-linear v-if="loading" indeterminate color="primary" class="mb-4 rounded-lg" />

        <div v-if="!loading && allScheduleOptions.length === 0 && !error && conflictReasons.length > 0">
          <v-alert type="warning" variant="tonal" icon="mdi-alert-circle-outline" class="rounded-xl pa-5 border-thin">
            <div class="text-title-large font-weight-bold mb-2">Não foi possível gerar grades de horários</div>
            <div class="text-body-large mb-3">
              Encontramos conflitos que impedem a combinação das disciplinas selecionadas:
            </div>
            <ul class="pl-5 mb-4">
              <li v-for="(reason, rIdx) in conflictReasons" :key="rIdx" class="mb-3 font-weight-medium text-body-large" style="white-space: pre-line;">
                {{ reason }}
              </li>
            </ul>
            <v-btn color="primary" variant="flat" prepend-icon="mdi-arrow-left" class="text-none font-weight-bold rounded-lg" @click="$emit('back')">
              Voltar e Ajustar Disciplinas
            </v-btn>
          </v-alert>
        </div>

        <div v-else-if="!loading && allScheduleOptions.length === 0 && !error && (unavailableReasons.length > 0 || restrictedReasons.length > 0)">
          <v-alert v-if="unavailableReasons.length > 0" type="info" variant="tonal" icon="mdi-calendar-remove-outline" class="rounded-xl pa-5 border-thin mb-4">
            <div class="text-title-large font-weight-bold mb-2">Sem turma cadastrada para este período ainda</div>
            <div class="text-body-large mb-3">
              Normal para semestres futuros - só existem turmas cadastradas para o período atual ({{ dataService.getCurrentSemester() }}). Não é um conflito de horário.
            </div>
            <ul class="pl-5" :class="restrictedReasons.length > 0 ? '' : 'mb-4'">
              <li v-for="(reason, rIdx) in unavailableReasons" :key="rIdx" class="mb-2 text-body-large" style="white-space: pre-line;">
                {{ reason }}
              </li>
            </ul>
          </v-alert>
          <v-alert v-if="restrictedReasons.length > 0" type="warning" variant="tonal" icon="mdi-account-alert-outline" class="rounded-xl pa-5 border-thin">
            <div class="text-title-large font-weight-bold mb-2">Turma existe, mas restrita a outro currículo</div>
            <div class="text-body-large mb-3">
              Essas disciplinas têm turma aberta neste período, mas só para o outro currículo. Confirme no Portal do Aluno se também há vaga para o seu currículo:
            </div>
            <ul class="pl-5 mb-4">
              <li v-for="(reason, rIdx) in restrictedReasons" :key="rIdx" class="mb-2 text-body-large" style="white-space: pre-line;">
                {{ reason }}
              </li>
            </ul>
          </v-alert>
          <v-btn color="primary" variant="flat" prepend-icon="mdi-arrow-left" class="text-none font-weight-bold rounded-lg mt-2" @click="$emit('back')">
            Voltar
          </v-btn>
        </div>

        <div v-else-if="!loading && allScheduleOptions.length > 0 && scheduleOptions.length === 0 && !error">
          <v-alert type="warning" variant="tonal" icon="mdi-filter-remove" class="rounded-xl pa-5 border-thin">
            <div class="text-title-large font-weight-bold mb-2">Nenhuma grade passou pelos filtros</div>
            <div class="text-body-large mb-3">
              {{ hasFixedSections
                ? 'As turmas que você fixou não cabem juntas em nenhuma das grades mostradas.'
                : 'Todas as grades têm aulas em câmpus diferentes com menos de 1h de intervalo.' }}
            </div>
            <div class="d-flex flex-wrap ga-2">
              <v-btn v-if="hasFixedSections" color="primary" variant="flat" prepend-icon="mdi-pin-off" class="text-none font-weight-bold rounded-lg" @click="clearFixedSections">
                Limpar turmas fixadas
              </v-btn>
              <v-btn v-if="filterInterCampus" color="primary" :variant="hasFixedSections ? 'tonal' : 'flat'" prepend-icon="mdi-bus" class="text-none font-weight-bold rounded-lg" @click="filterInterCampus = false">
                Aceitar pouco tempo entre câmpus
              </v-btn>
            </div>
          </v-alert>
        </div>

        <v-alert v-else-if="!loading && allScheduleOptions.length === 0 && !error" type="info" variant="tonal" class="rounded-xl pa-5 border-thin">
          <div class="text-body-large mb-3">Nenhuma grade para mostrar: escolha primeiro as disciplinas que você quer cursar.</div>
          <v-btn color="primary" variant="flat" prepend-icon="mdi-arrow-left" class="text-none font-weight-bold rounded-lg" @click="emit('back')">
            Escolher disciplinas
          </v-btn>
        </v-alert>

        <div v-else-if="allScheduleOptions.length > 0">
          <v-expansion-panels :model-value="mobile ? undefined : 0" class="mb-6">
            <v-expansion-panel class="rounded-xl border-thin bg-surface-light" elevation="0">
              <v-expansion-panel-title>
                <div class="d-flex align-center ga-2 flex-wrap">
                  <v-icon color="primary" icon="mdi-filter-variant"></v-icon>
                  <span class="text-title-medium font-weight-bold">Filtrar e ordenar</span>
                  <v-chip size="small" color="primary" variant="tonal" class="font-weight-bold">
                    Exibindo {{ scheduleOptions.length }} de {{ allScheduleOptions.length }} grades possíveis
                  </v-chip>
                </div>
              </v-expansion-panel-title>
              <v-expansion-panel-text>
                <div class="d-flex align-center justify-space-between flex-wrap ga-2 mb-2">
                  <span class="text-body-medium font-weight-bold">Fixar turmas</span>
                  <v-btn
                    v-if="hasFixedSections"
                    size="small"
                    color="error"
                    variant="text"
                    prepend-icon="mdi-close-circle-outline"
                    class="text-none font-weight-bold"
                    @click="clearFixedSections"
                  >
                    Limpar turmas fixadas
                  </v-btn>
                </div>

                <div class="d-flex flex-wrap ga-2">
                  <v-menu v-for="course in availableCoursesInSchedules" :key="course.code">
                    <template v-slot:activator="{ props }">
                      <v-btn
                        v-bind="props"
                        size="small"
                        :color="fixedSections[course.code] ? 'primary' : 'default'"
                        :variant="fixedSections[course.code] ? 'flat' : 'outlined'"
                        class="pin-btn text-none font-weight-medium rounded-lg"
                        prepend-icon="mdi-pin"
                        append-icon="mdi-chevron-down"
                      >
                        {{ course.name || course.code }}:
                        <strong class="ml-1">
                          {{ fixedSections[course.code] ? 'Turma ' + fixedSections[course.code] : 'Todas as Turmas' }}
                        </strong>
                      </v-btn>
                    </template>
                    <v-list class="rounded-lg elevation-3">
                      <v-list-item
                        @click="setFixedSection(course.code, null)"
                        :active="!fixedSections[course.code]"
                      >
                        <v-list-item-title class="font-weight-medium">Todas as Turmas (Sem filtro)</v-list-item-title>
                      </v-list-item>
                      <v-divider class="my-1"></v-divider>
                      <v-list-item
                        v-for="sec in getAvailableSectionsForCourse(course.code)"
                        :key="sec.section_code"
                        @click="setFixedSection(course.code, sec.section_code)"
                        :active="fixedSections[course.code] === sec.section_code"
                      >
                        <template v-slot:prepend>
                          <v-icon :icon="fixedSections[course.code] === sec.section_code ? 'mdi-pin' : 'mdi-pin-outline'" color="primary"></v-icon>
                        </template>
                        <v-list-item-title class="font-weight-bold d-flex align-center justify-space-between">
                          <span>Turma {{ sec.section_code }}</span>
                          <span v-if="dataService.getSectionCapacity(sec, curriculumService.getSelectedCourse()) !== null" class="text-body-small opacity-90 d-inline-flex align-center ml-2" :title="`Vagas oferecidas para veteranos: ${dataService.getSectionCapacity(sec, curriculumService.getSelectedCourse())}`">
                            <v-icon icon="mdi-account-group" size="x-small" class="mr-1"></v-icon>{{ dataService.getSectionCapacity(sec, curriculumService.getSelectedCourse()) }}
                          </span>
                        </v-list-item-title>
                        <v-list-item-subtitle>
                          Prof: {{ sec.professor_name }}
                        </v-list-item-subtitle>
                      </v-list-item>
                    </v-list>
                  </v-menu>
                </div>

                <!-- Câmpus e ordem -->
                <div class="d-flex flex-wrap align-center justify-space-between ga-3 mt-4 pt-3 border-top-thin">
                  <v-switch
                    v-model="filterInterCampus"
                    color="primary"
                    label="Evitar disciplinas em campi distintos com intervalo inferior a 1h"
                    hide-details
                    density="compact"
                    class="font-weight-medium"
                  ></v-switch>

                  <v-select
                    v-model="sortBy"
                    :items="SORT_OPTIONS"
                    label="Ordenar por"
                    density="compact"
                    variant="outlined"
                    hide-details
                    style="max-width: 240px; min-width: 200px"
                  ></v-select>
                </div>
              </v-expansion-panel-text>
            </v-expansion-panel>
          </v-expansion-panels>

          <v-alert
            v-if="compareSelection.length === 2"
            type="info"
            variant="tonal"
            class="mb-4"
            closable
            @click:close="compareSelection = []"
          >
            <div class="d-flex align-center justify-space-between flex-wrap ga-2">
              <span class="font-weight-medium">2 opções selecionadas para comparar.</span>
              <v-btn color="primary" variant="flat" size="small" class="font-weight-bold rounded-lg" @click="compareDialogOpen = true">
                Comparar agora
              </v-btn>
            </div>
          </v-alert>

          <div class="results" :class="{ 'results-mobile': mobile }">
            <div ref="optionsListRef" class="options-list" role="group" aria-label="Opções de grade">
              <button
                v-for="({ option, days, gaps, sections }, index) in thumbs"
                :key="index"
                type="button"
                class="option-thumb rounded-lg"
                :class="{ 'option-thumb-current': option === currentOption }"
                :aria-pressed="option === currentOption"
                @click="chosenOption = option"
              >
                <span class="d-flex align-center justify-space-between mb-1">
                  <strong class="text-body-medium font-weight-bold">Opção {{ index + 1 }}</strong>
                  <v-icon v-if="isSelectedForCompare(option)" icon="mdi-compare-horizontal" size="16" color="primary" title="Selecionada para comparar"></v-icon>
                </span>
                <ScheduleThumb :items="option.items" :colors="colors" :scale="thumbScale" />
                <span class="d-block text-body-small mt-1">{{ days }}</span>
                <span class="d-block text-body-small text-medium-emphasis">{{ gaps }}</span>
                <span class="d-flex flex-wrap ga-1 text-body-small">
                  Turmas:
                  <strong v-for="item in sections" :key="item.course_code" :class="`text-${colors[item.course_code]}`" :title="item.course_name">{{ item.section_code }}</strong>
                </span>
              </button>
            </div>

            <v-card variant="outlined" class="current-option rounded-xl border-thin">
              <v-card-title class="text-title-medium font-weight-bold pa-4 d-flex justify-space-between align-center flex-wrap border-bottom ga-2">
                <div class="d-flex align-center ga-2 flex-wrap">
                  <span class="text-title-large font-weight-bold">Opção {{ currentIndex + 1 }}</span>
                  <v-chip size="small" color="primary" variant="tonal" class="font-weight-bold">
                    {{ countCourses(currentOption.items) }} disciplina(s)
                  </v-chip>
                  <v-chip size="small" color="success" variant="tonal" class="font-weight-bold">
                    {{ dataService.getScheduleTotalCredits(currentOption.items) }} créditos
                  </v-chip>
                </div>
                <div class="d-flex align-center ga-2 flex-wrap">
                  <v-btn
                    color="success"
                    variant="flat"
                    size="small"
                    prepend-icon="mdi-bookmark-plus-outline"
                    class="rounded-lg font-weight-bold"
                    @click="saveScheduleOption(currentOption, currentIndex)"
                  >
                    Salvar grade
                  </v-btn>
                  <v-btn
                    color="warning"
                    variant="flat"
                    size="small"
                    prepend-icon="mdi-star-plus-outline"
                    class="rounded-lg font-weight-bold"
                    @click="electivesModalRef.open(currentOption)"
                  >
                    Ver eletivas compatíveis
                  </v-btn>
                  <v-btn
                    color="primary"
                    variant="flat"
                    size="small"
                    prepend-icon="mdi-file-pdf-box"
                    class="rounded-lg font-weight-bold"
                    @click="printSchedule(currentOption.items)"
                  >
                    Salvar PDF
                  </v-btn>
                  <v-btn
                    color="primary"
                    variant="tonal"
                    size="small"
                    prepend-icon="mdi-calendar-export-outline"
                    class="rounded-lg font-weight-bold"
                    @click="icsDialogRef.open(currentOption.items)"
                  >
                    Exportar .ics
                  </v-btn>
                  <v-btn
                    :color="isSelectedForCompare(currentOption) ? 'primary' : undefined"
                    :variant="isSelectedForCompare(currentOption) ? 'flat' : 'outlined'"
                    size="small"
                    prepend-icon="mdi-compare-horizontal"
                    class="rounded-lg font-weight-bold"
                    :disabled="!isSelectedForCompare(currentOption) && compareSelection.length >= 2"
                    @click="toggleCompareSelection(currentOption)"
                  >
                    {{ isSelectedForCompare(currentOption) ? 'Selecionado p/ comparar' : 'Comparar' }}
                  </v-btn>
                </div>
              </v-card-title>

              <v-card-text class="pa-4">
                <div class="d-flex flex-wrap ga-2 mb-3">
                  <v-chip v-for="stat in statsLabels(currentOption.items)" :key="stat.icon" size="small" variant="outlined" :prepend-icon="stat.icon">
                    {{ stat.text }}
                  </v-chip>
                  <v-chip
                    v-for="course in currentOption.skipped"
                    :key="course.code"
                    size="small"
                    color="warning"
                    variant="tonal"
                    prepend-icon="mdi-calendar-remove-outline"
                    title="Disciplina opcional que não coube nesta grade"
                  >
                    Não coube: {{ course.name || course.code }}
                  </v-chip>
                </div>
                <ScheduleCalendar
                  v-model:view-mode="scheduleViewMode"
                  v-model:day="selectedTimelineDay"
                  :items="currentOption.items"
                  :colors="colors"
                  :fixed-sections="fixedSections"
                  @remove-elective="removeElectiveFromSchedule(currentOption, $event)"
                  @toggle-pin="togglePinSection($event.course_code, $event.section_code)"
                />
              </v-card-text>
            </v-card>
          </div>
        </div>
      </v-card-text>
    </v-card>

    <!-- Modal de Sugestão de Eletivas -->
    <ElectiveSuggestionsModal ref="electivesModalRef" @add-section="onAddElectiveSection" />

    <v-dialog v-model="compareDialogOpen" max-width="1600" scrollable>
      <v-card class="rounded-xl">
        <v-card-title class="d-flex align-center justify-space-between pa-4 border-bottom">
          <span class="text-title-large font-weight-bold">Comparar horários</span>
          <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="compareDialogOpen = false"></v-btn>
        </v-card-title>
        <v-card-text class="pa-4">
          <v-row>
            <v-col v-for="(gradeObj, i) in compareSelection" :key="i" cols="12" md="6">
              <div class="text-title-medium font-weight-bold mb-2">
                Opção {{ scheduleOptions.indexOf(gradeObj) + 1 }}
                <v-chip size="small" color="success" variant="tonal" class="ml-2 font-weight-bold">
                  {{ dataService.getScheduleTotalCredits(gradeObj.items) }} créditos
                </v-chip>
              </div>
              <ScheduleCalendar :items="gradeObj.items" :colors="colors" compact />
            </v-col>
          </v-row>
        </v-card-text>
      </v-card>
    </v-dialog>

    <IcsDialog ref="icsDialogRef" />
  </v-container>
</template>

<style scoped>
.results {
  display: grid;
  grid-template-columns: 184px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.options-list {
  position: sticky;
  top: 84px;
  max-height: calc(100vh - 150px);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 2px;
}
/* No celular, a lista vira uma faixa que desliza para o lado. */
.results-mobile {
  grid-template-columns: minmax(0, 1fr);
}
.results-mobile .options-list {
  position: static;
  flex-direction: row;
  overflow: auto hidden;
  padding-bottom: 8px;
}
.option-thumb {
  flex: 0 0 auto;
  padding: 8px;
  text-align: start;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.2);
}
.results-mobile .option-thumb {
  width: 150px;
}
.option-thumb:hover {
  background-color: rgba(var(--v-theme-primary), 0.06);
}
.option-thumb-current {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 1px rgb(var(--v-theme-primary));
}
.option-thumb:focus-visible {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: -1px;
}
/* Nome comprido quebra linha em vez de sair do botão, no celular. */
.pin-btn {
  max-width: 100%;
  height: auto !important;
  min-height: 28px;
}
.pin-btn :deep(.v-btn__content) {
  white-space: normal;
  flex-wrap: wrap;
}
.shadow-premium {
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05) !important;
}

.border-bottom {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.08) !important;
}

.border-thin {
  border: 1px solid rgba(var(--v-border-color), 0.08) !important;
}

.border-top-thin {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>

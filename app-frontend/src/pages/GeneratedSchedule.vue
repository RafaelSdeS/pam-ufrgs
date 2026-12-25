<script setup>
import { onMounted, ref, computed, watch } from 'vue'
import { dataService } from '../services/dataService'
import { scheduleGeneratorService } from '../services/scheduleGeneratorService'
import { curriculumService } from '../services/curriculumService'
import { showSnackbar } from '../composables/useSnackbar'
import { countCourses, dayIndex, formatDuration, formatRoom, hasInterCampusConflict, scheduleStats, sectionKey, sectionToItems, withoutSection } from '../utils/schedule'
import { printSchedule } from '../utils/schedulePdf'
import ElectiveSuggestionsModal from '../components/ElectiveSuggestionsModal.vue'
import ScheduleCalendar from '../components/ScheduleCalendar.vue'

// Modo e dia valem para todas as opções da lista; sem modo escolhido, o calendário decide pela tela.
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

// Um calendário por opção pesa na tela, e quase ninguém passa das primeiras.
const PAGE_SIZE = 10
const visibleCount = ref(PAGE_SIZE)
const visibleOptions = computed(() => scheduleOptions.value.slice(0, visibleCount.value))
watch([sortBy, filterInterCampus, fixedSections, allScheduleOptions], () => { visibleCount.value = PAGE_SIZE }, { deep: 1 })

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

const icsDialogOpen = ref(false)
const icsDialogGrade = ref(null)
const icsStartDate = ref('')
const icsEndDate = ref('')
const icsError = ref('')

const openIcsDialog = (gradeObj) => {
  icsDialogGrade.value = gradeObj
  icsStartDate.value = ''
  icsEndDate.value = ''
  icsError.value = ''
  icsDialogOpen.value = true
}

const icsPad2 = n => String(n).padStart(2, '0')

const toIcsLocalDateTime = (date, hhmmss) => {
  const [h, m] = (hhmmss || '00:00:00').split(':').map(Number)
  return `${date.getFullYear()}${icsPad2(date.getMonth() + 1)}${icsPad2(date.getDate())}T${icsPad2(h)}${icsPad2(m || 0)}00`
}

const toIcsUtcStamp = (date) =>
  `${date.getUTCFullYear()}${icsPad2(date.getUTCMonth() + 1)}${icsPad2(date.getUTCDate())}T${icsPad2(date.getUTCHours())}${icsPad2(date.getUTCMinutes())}${icsPad2(date.getUTCSeconds())}Z`

// RFC 5545 pede escape de vírgula/ponto-e-vírgula/barra invertida em valores de texto.
const icsEscapeText = (str) => String(str || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n')

function confirmExportICS() {
  const gradeObj = icsDialogGrade.value
  icsError.value = ''
  if (!gradeObj || !icsStartDate.value || !icsEndDate.value) {
    icsError.value = 'Informe as duas datas.'
    return
  }
  const start = new Date(`${icsStartDate.value}T00:00:00`)
  const end = new Date(`${icsEndDate.value}T23:59:59`)
  if (end < start) {
    icsError.value = 'A data de fim precisa ser depois da data de início.'
    return
  }

  const untilStr = `${end.getFullYear()}${icsPad2(end.getMonth() + 1)}${icsPad2(end.getDate())}T235959`
  const dtstamp = toIcsUtcStamp(new Date())

  // ponytail: sem line-folding de RFC 5545 (linhas <=75 octetos) - SUMMARY/LOCATION aqui são
  // curtos o bastante pra todo client testado aceitar sem folding; revisitar se algum campo
  // longo (ex: observação de turma) entrar nesses valores no futuro.
  const events = (gradeObj.items || []).map(item => {
    const isoWeekday = dayIndex(item.day_of_week)
    if (!isoWeekday || !item.start_time || !item.end_time) return null
    // Acha a 1ª ocorrência do dia da semana do item a partir da data de início, não importa
    // em que dia da semana a data de início caia.
    const jsWeekday = isoWeekday % 7 // dayIndex: 1=segunda..7=domingo; Date#getDay: 0=domingo..6=sábado
    const firstOccurrence = new Date(start)
    firstOccurrence.setDate(firstOccurrence.getDate() + ((jsWeekday - firstOccurrence.getDay() + 7) % 7))
    if (firstOccurrence > end) return null

    return [
      'BEGIN:VEVENT',
      `UID:${sectionKey(item)}-${isoWeekday}-${item.start_time}@pam-ufrgs`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${toIcsLocalDateTime(firstOccurrence, item.start_time)}`,
      `DTEND:${toIcsLocalDateTime(firstOccurrence, item.end_time)}`,
      `RRULE:FREQ=WEEKLY;UNTIL=${untilStr}`,
      `SUMMARY:${icsEscapeText(`${item.course_name || item.course_code} (${item.course_code})`)}`,
      ...(formatRoom(item.room) ? [`LOCATION:${icsEscapeText(formatRoom(item.room))}`] : []),
      'END:VEVENT'
    ].join('\r\n')
  }).filter(Boolean)

  if (events.length === 0) {
    icsError.value = 'Nenhuma aula cai dentro do período informado.'
    return
  }

  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PAM UFRGS//Previsão de Horário//PT', ...events, 'END:VCALENDAR'].join('\r\n')

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'horario-pam-ufrgs.ics'
  a.click()
  URL.revokeObjectURL(url)

  icsDialogOpen.value = false
}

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
  <v-container>
    <v-card class="mx-auto rounded-xl shadow-premium" elevation="2">
      <v-card-title class="text-h4 font-weight-bold pa-6 d-flex align-center justify-space-between border-bottom">
        <div class="d-flex align-center ga-3">
          <v-icon icon="mdi-calendar-multiple-check" color="primary" size="x-large"></v-icon>
          Grades de Horários Geradas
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
            <div class="text-h6 font-weight-bold mb-2">Não foi possível gerar grades de horários</div>
            <div class="text-body-1 mb-3">
              Encontramos conflitos que impedem a combinação das disciplinas selecionadas:
            </div>
            <ul class="pl-5 mb-4">
              <li v-for="(reason, rIdx) in conflictReasons" :key="rIdx" class="mb-3 font-weight-medium text-body-1" style="white-space: pre-line;">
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
            <div class="text-h6 font-weight-bold mb-2">Sem turma cadastrada para este período ainda</div>
            <div class="text-body-1 mb-3">
              Normal para semestres futuros - só existem turmas cadastradas para o período atual ({{ dataService.getCurrentSemester() }}). Não é um conflito de horário.
            </div>
            <ul class="pl-5" :class="restrictedReasons.length > 0 ? '' : 'mb-4'">
              <li v-for="(reason, rIdx) in unavailableReasons" :key="rIdx" class="mb-2 text-body-1" style="white-space: pre-line;">
                {{ reason }}
              </li>
            </ul>
          </v-alert>
          <v-alert v-if="restrictedReasons.length > 0" type="warning" variant="tonal" icon="mdi-account-alert-outline" class="rounded-xl pa-5 border-thin">
            <div class="text-h6 font-weight-bold mb-2">Turma existe, mas restrita a outro currículo</div>
            <div class="text-body-1 mb-3">
              Essas disciplinas têm turma aberta neste período, mas só para o outro currículo. Confirme no Portal do Aluno se também há vaga para o seu currículo:
            </div>
            <ul class="pl-5 mb-4">
              <li v-for="(reason, rIdx) in restrictedReasons" :key="rIdx" class="mb-2 text-body-1" style="white-space: pre-line;">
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
            <div class="text-h6 font-weight-bold mb-2">Nenhuma grade corresponde às turmas fixadas</div>
            <div class="text-body-1 mb-3">
              As turmas que você fixou possuem conflito de horário entre si ou não formam uma grade compatível.
            </div>
            <v-btn color="primary" variant="flat" prepend-icon="mdi-refresh" class="text-none font-weight-bold rounded-lg" @click="clearFixedSections">
              Limpar Fixações de Turma
            </v-btn>
          </v-alert>
        </div>

        <div v-else-if="allScheduleOptions.length > 0">
          <!-- PAINEL FIXAR TURMAS (PÓS-FILTRO) -->
          <v-card variant="outlined" class="mb-6 rounded-xl border-thin bg-surface-light">
            <v-card-text class="pa-4">
              <div class="d-flex align-center justify-space-between flex-wrap ga-3 mb-3">
                <div class="d-flex align-center ga-2 flex-wrap">
                  <v-icon color="primary" icon="mdi-pin-outline"></v-icon>
                  <span class="text-subtitle-1 font-weight-bold">Fixar Turmas para Filtrar Grades</span>
                  <v-chip size="small" color="primary" variant="tonal" class="ml-2 font-weight-bold">
                    Exibindo {{ scheduleOptions.length }} de {{ allScheduleOptions.length }} grades possíveis
                  </v-chip>
                </div>
                <v-btn
                  v-if="Object.keys(fixedSections).length > 0"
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
                      class="text-none font-weight-medium rounded-lg"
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
                        <span v-if="dataService.getSectionCapacity(sec, curriculumService.getSelectedCourse()) !== null" class="text-caption opacity-90 d-inline-flex align-center ml-2" :title="`Vagas oferecidas para veteranos: ${dataService.getSectionCapacity(sec, curriculumService.getSelectedCourse())}`">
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

              <!-- Switch e Legenda de Campi -->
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

                <div class="d-flex align-center flex-wrap ga-2">
                  <span class="text-caption font-weight-bold">Legenda de Campi:</span>
                  <v-chip size="small" color="primary" variant="flat" prepend-icon="mdi-domain">Centro</v-chip>
                  <v-chip size="small" color="success" variant="flat" prepend-icon="mdi-pine-tree">Vale</v-chip>
                  <v-chip size="small" color="purple" variant="flat" prepend-icon="mdi-hospital-building">Saúde</v-chip>
                  <v-chip size="small" color="warning" variant="flat" prepend-icon="mdi-help-circle-outline">Não Informado</v-chip>
                </div>
              </div>
            </v-card-text>
          </v-card>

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

          <v-row>
          <v-col
            v-for="(gradeObj, scheduleIndex) in visibleOptions"
            :key="scheduleIndex"
            cols="12"
          >
            <v-card variant="outlined" class="mb-6 rounded-xl border-thin">
              <v-card-title class="text-subtitle-1 font-weight-bold pa-4 d-flex justify-space-between align-center flex-wrap border-bottom ga-2">
                <div class="d-flex align-center ga-2 flex-wrap">
                  <span class="text-h6 font-weight-bold">Opção {{ scheduleIndex + 1 }}</span>
                  <v-chip size="small" color="primary" variant="tonal" class="font-weight-bold">
                    {{ countCourses(gradeObj.items) }} disciplina(s)
                  </v-chip>
                  <v-chip size="small" color="success" variant="tonal" class="font-weight-bold">
                    {{ dataService.getScheduleTotalCredits(gradeObj.items) }} créditos
                  </v-chip>
                </div>
                <div class="d-flex align-center ga-2 flex-wrap">
                  <v-btn
                    color="success"
                    variant="flat"
                    size="small"
                    prepend-icon="mdi-bookmark-plus-outline"
                    class="rounded-lg font-weight-bold"
                    @click="saveScheduleOption(gradeObj, scheduleIndex)"
                  >
                    Salvar grade
                  </v-btn>
                  <v-btn
                    color="warning"
                    variant="flat"
                    size="small"
                    prepend-icon="mdi-star-plus-outline"
                    class="rounded-lg font-weight-bold"
                    @click="electivesModalRef.open(gradeObj)"
                  >
                    Ver eletivas compatíveis
                  </v-btn>
                  <v-btn
                    color="primary"
                    variant="flat"
                    size="small"
                    prepend-icon="mdi-file-pdf-box"
                    class="rounded-lg font-weight-bold"
                    @click="printSchedule(gradeObj.items)"
                  >
                    Salvar PDF
                  </v-btn>
                  <v-btn
                    color="primary"
                    variant="tonal"
                    size="small"
                    prepend-icon="mdi-calendar-export-outline"
                    class="rounded-lg font-weight-bold"
                    @click="openIcsDialog(gradeObj)"
                  >
                    Exportar .ics
                  </v-btn>
                  <v-btn
                    :color="isSelectedForCompare(gradeObj) ? 'primary' : undefined"
                    :variant="isSelectedForCompare(gradeObj) ? 'flat' : 'outlined'"
                    size="small"
                    prepend-icon="mdi-compare-horizontal"
                    class="rounded-lg font-weight-bold"
                    :disabled="!isSelectedForCompare(gradeObj) && compareSelection.length >= 2"
                    @click="toggleCompareSelection(gradeObj)"
                  >
                    {{ isSelectedForCompare(gradeObj) ? 'Selecionado p/ comparar' : 'Comparar' }}
                  </v-btn>
                </div>
              </v-card-title>

              <v-card-text class="pa-4">
                <div class="d-flex flex-wrap ga-2 mb-3">
                  <v-chip v-for="stat in statsLabels(gradeObj.items)" :key="stat.icon" size="small" variant="outlined" :prepend-icon="stat.icon">
                    {{ stat.text }}
                  </v-chip>
                  <v-chip
                    v-for="course in gradeObj.skipped"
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
                  :items="gradeObj.items"
                  :fixed-sections="fixedSections"
                  @remove-elective="removeElectiveFromSchedule(gradeObj, $event)"
                  @toggle-pin="togglePinSection($event.course_code, $event.section_code)"
                />
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>
          <div v-if="visibleCount < scheduleOptions.length" class="text-center">
            <v-btn color="primary" variant="tonal" prepend-icon="mdi-chevron-down" class="rounded-lg font-weight-bold" @click="visibleCount += PAGE_SIZE">
              Mostrar mais ({{ scheduleOptions.length - visibleCount }} restantes)
            </v-btn>
          </div>
        </div>
      </v-card-text>
    </v-card>

    <!-- Modal de Sugestão de Eletivas -->
    <ElectiveSuggestionsModal ref="electivesModalRef" @add-section="onAddElectiveSection" />

    <v-dialog v-model="compareDialogOpen" max-width="1600" scrollable>
      <v-card class="rounded-xl">
        <v-card-title class="d-flex align-center justify-space-between pa-4 border-bottom">
          <span class="text-h6 font-weight-bold">Comparar horários</span>
          <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="compareDialogOpen = false"></v-btn>
        </v-card-title>
        <v-card-text class="pa-4">
          <v-row>
            <v-col v-for="(gradeObj, i) in compareSelection" :key="i" cols="12" md="6">
              <div class="text-subtitle-1 font-weight-bold mb-2">
                Opção {{ scheduleOptions.indexOf(gradeObj) + 1 }}
                <v-chip size="small" color="success" variant="tonal" class="ml-2 font-weight-bold">
                  {{ dataService.getScheduleTotalCredits(gradeObj.items) }} créditos
                </v-chip>
              </div>
              <ScheduleCalendar :items="gradeObj.items" compact />
            </v-col>
          </v-row>
        </v-card-text>
      </v-card>
    </v-dialog>

    <v-dialog v-model="icsDialogOpen" max-width="420">
      <v-card class="rounded-xl">
        <v-card-title class="d-flex align-center justify-space-between pa-4">
          <span class="text-h6 font-weight-bold">Exportar .ics</span>
          <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="icsDialogOpen = false"></v-btn>
        </v-card-title>
        <v-card-text class="pa-4 pt-0">
          <div class="text-caption text-medium-emphasis mb-3">
            Informe o período do semestre pra gerar os eventos recorrentes semanais corretamente.
          </div>
          <v-text-field
            v-model="icsStartDate"
            type="date"
            label="Data de início do semestre"
            variant="outlined"
            density="comfortable"
            hide-details
            class="mb-3"
          ></v-text-field>
          <v-text-field
            v-model="icsEndDate"
            type="date"
            label="Data de fim do semestre"
            variant="outlined"
            density="comfortable"
            hide-details
          ></v-text-field>
          <v-alert v-if="icsError" type="error" variant="tonal" density="compact" class="mt-3">{{ icsError }}</v-alert>
        </v-card-text>
        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="icsDialogOpen = false">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" class="font-weight-bold rounded-lg" @click="confirmExportICS">Exportar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<style scoped>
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

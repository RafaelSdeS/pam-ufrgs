<script setup>
// Grades possíveis para as disciplinas escolhidas: a lista de opções e a que está aberta.
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { dataService } from '../services/dataService'
import { createFilters, pageFilters, scheduleOptionsService } from '../services/scheduleOptionsService'
import { showSnackbar } from '../composables/useSnackbar'
import { campusDays, countCourses, courseColors, formatDuration, hasInterCampusConflict, layoutSchedule, scheduleStats, sectionToItems, uniqueSections, withoutSection } from '../utils/schedule'
import { printSchedule } from '../utils/schedulePdf'
import CampusChip from '../components/CampusChip.vue'
import ElectiveSuggestionsModal from '../components/ElectiveSuggestionsModal.vue'
import IcsDialog from '../components/IcsDialog.vue'
import ScheduleCalendar from '../components/ScheduleCalendar.vue'
import ScheduleThumb from '../components/ScheduleThumb.vue'

const props = defineProps({
  // Aberta sobre a previsão, com as disciplinas de outro semestre: não usa os filtros da página.
  preview: Boolean
})
const emit = defineEmits(['back'])

const { mobile } = useDisplay()

// Modo e dia continuam ao trocar de opção; sem modo escolhido, o calendário decide pela tela.
const scheduleViewMode = ref()
const selectedTimelineDay = ref(1)

const filters = props.preview ? reactive(createFilters()) : pageFilters
const result = ref({ options: [], conflictReasons: [], unavailableReasons: [], restrictedReasons: [] })
const allScheduleOptions = computed(() => result.value.options)
const loading = ref(true)
const error = ref('')

const SORT_OPTIONS = [
  { title: 'Recomendadas', value: 'score' },
  { title: 'Menos dias de aula', value: 'days', compare: (a, b) => a.activeDays - b.activeDays },
  { title: 'Menos janelas', value: 'gaps', compare: (a, b) => a.gapMinutes - b.gapMinutes },
  { title: 'Começa mais tarde', value: 'start', compare: (a, b) => b.earliestStart - a.earliestStart }
]

const pins = computed(() => scheduleOptionsService.activePins(allScheduleOptions.value, filters))
const pinCount = computed(() => Object.keys(pins.value).length)
const hasTightCampus = computed(() => allScheduleOptions.value.some(option => hasInterCampusConflict(option.items)))

// Empate mantém a ordem recomendada: o sort é estável.
const scheduleOptions = computed(() => {
  const filtered = scheduleOptionsService.filter(allScheduleOptions.value, filters)
  const compare = SORT_OPTIONS.find(o => o.value === filters.sortBy).compare
  if (!compare) return filtered
  const stats = new Map(filtered.map(option => [option, scheduleStats(option.items)]))
  return filtered.sort((a, b) => compare(stats.get(a), stats.get(b)))
})

// Uma opção aberta por vez. Ela continua aberta quando um filtro muda, se ainda estiver na lista.
const chosenOption = ref(null)
const currentOption = computed(() => scheduleOptions.value.includes(chosenOption.value) ? chosenOption.value : scheduleOptions.value[0])
const optionNumber = option => scheduleOptions.value.indexOf(option) + 1
watch(currentOption, (option) => { if (option) chosenOption.value = option })

const optionsListRef = ref(null)
watch(() => filters.sortBy, () => {
  chosenOption.value = null
  optionsListRef.value?.scrollTo(0, 0)
})

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// Cores e escala saem de todas as opções juntas, para dar para comparar uma com a outra.
const allItems = computed(() => allScheduleOptions.value.flatMap(option => option.items))
const colors = computed(() => courseColors(allItems.value))
const thumbScale = computed(() => layoutSchedule(allItems.value))
const thumbs = computed(() => scheduleOptions.value.map(option => {
  const { activeDays, gapMinutes, earliestStart } = scheduleStats(option.items)
  return {
    option,
    days: `${plural(activeDays, 'dia')}${earliestStart === null ? '' : `, desde ${formatDuration(earliestStart)}`}`,
    gaps: gapMinutes ? `${formatDuration(gapMinutes)} de janelas` : 'Sem janelas',
    campuses: campusDays(option.items).map(({ campus }) => campus),
    // Muitas opções têm o mesmo horário e só mudam a turma: sem isto, pareceriam repetidas.
    sections: uniqueSections(option.items)
  }
}))

const statsText = (items) => {
  const { activeDays, freeDays, gapMinutes, earliestStart } = scheduleStats(items)
  return [
    plural(countCourses(items), 'disciplina'),
    `${dataService.getScheduleTotalCredits(items)} créditos`,
    `${plural(activeDays, 'dia')} de aula`,
    freeDays.length > 0 && `livre: ${freeDays.map(day => day.replace('-feira', '').toLowerCase()).join(', ')}`,
    gapMinutes ? `${formatDuration(gapMinutes)} de janelas por semana` : 'sem janelas',
    earliestStart !== null && `começa às ${formatDuration(earliestStart)}`
  ].filter(Boolean).join(' · ')
}

// Turmas que aparecem nas opções, por disciplina, para fixar uma delas.
const pinnableCourses = computed(() => {
  const byCourse = new Map()
  uniqueSections(allItems.value).forEach(item => {
    if (!byCourse.has(item.course_code)) byCourse.set(item.course_code, { code: item.course_code, name: item.course_name, sections: [] })
    const campuses = campusDays(allItems.value.filter(i => i.course_code === item.course_code && i.section_code === item.section_code))
    byCourse.get(item.course_code).sections.push({
      value: item.section_code,
      title: `Turma ${item.section_code}`,
      subtitle: `${campuses.map(({ campus }) => campus).join(' e ')} · ${item.professor_name || 'Professor a definir'}`
    })
  })
  const list = [...byCourse.values()].sort((a, b) => a.name.localeCompare(b.name))
  list.forEach(course => course.sections.sort((a, b) => a.value.localeCompare(b.value)))
  return list
})
const courseName = code => pinnableCourses.value.find(course => course.code === code)?.name || code

const setPin = (courseCode, sectionCode) => {
  if (sectionCode) filters.fixedSections[courseCode] = sectionCode
  else delete filters.fixedSections[courseCode]
}
const togglePin = ({ course_code, section_code }) =>
  setPin(course_code, filters.fixedSections[course_code] === section_code ? null : section_code)
const clearPins = () => { filters.fixedSections = {} }

const loadSchedules = async () => {
  loading.value = true
  error.value = ''
  // Cede a vez antes da busca, que é síncrona, senão a barra de carregamento nem aparece.
  await new Promise(resolve => setTimeout(resolve, 0))
  try {
    result.value = scheduleOptionsService.generate()
  } catch (err) {
    console.error('Erro ao gerar grades:', err)
    error.value = err?.message || String(err)
  } finally {
    loading.value = false
  }
}
onMounted(loadSchedules)

const electivesModalRef = ref(null)
const icsDialogRef = ref(null)

const saveScheduleOption = (gradeObj) => {
  const name = `Grade #${optionNumber(gradeObj)} (${plural(countCourses(gradeObj.items), 'disciplina')}) - ${new Date().toLocaleDateString('pt-BR')}`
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

// Comparar: escolhida a primeira opção, o próximo clique na lista abre as duas lado a lado.
const compareBase = ref(null)
const compareWith = ref(null)
const compareOpen = computed({
  get: () => Boolean(compareWith.value),
  set: (open) => { if (!open) compareBase.value = compareWith.value = null }
})

function selectOption(option) {
  if (compareBase.value && option !== compareBase.value) compareWith.value = option
  else chosenOption.value = option
}
</script>

<template>
  <div class="page">
    <div class="d-flex align-center flex-wrap ga-2 mb-4">
      <v-btn icon="mdi-arrow-left" variant="text" color="primary" :aria-label="preview ? 'Voltar à previsão' : 'Voltar às disciplinas'" :title="preview ? 'Voltar à previsão' : 'Voltar às disciplinas'" @click="emit('back')"></v-btn>
      <h1 class="text-headline-large font-weight-bold">Grades possíveis</h1>
      <v-chip v-if="allScheduleOptions.length" color="primary" variant="tonal" class="font-weight-bold">
        {{ scheduleOptions.length === allScheduleOptions.length ? scheduleOptions.length : `${scheduleOptions.length} de ${allScheduleOptions.length}` }}
      </v-chip>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4 rounded-lg">
      <div>{{ error }}</div>
      <v-btn color="error" variant="flat" class="mt-3 rounded-lg" @click="loadSchedules">Tentar novamente</v-btn>
    </v-alert>

    <v-progress-linear v-if="loading" indeterminate color="primary" class="mb-4 rounded-lg" />

    <div v-if="!loading && allScheduleOptions.length === 0 && !error && result.conflictReasons.length > 0">
      <v-alert type="warning" variant="tonal" icon="mdi-alert-circle-outline" class="rounded-xl pa-5 border-thin">
        <div class="text-title-large font-weight-bold mb-2">Não foi possível gerar grades de horários</div>
        <div class="text-body-large mb-3">
          Encontramos conflitos que impedem a combinação das disciplinas selecionadas:
        </div>
        <ul class="pl-5 mb-4">
          <li v-for="(reason, rIdx) in result.conflictReasons" :key="rIdx" class="mb-3 font-weight-medium text-body-large" style="white-space: pre-line;">
            {{ reason }}
          </li>
        </ul>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-arrow-left" class="text-none font-weight-bold rounded-lg" @click="$emit('back')">
          Voltar e Ajustar Disciplinas
        </v-btn>
      </v-alert>
    </div>

    <div v-else-if="!loading && allScheduleOptions.length === 0 && !error && (result.unavailableReasons.length > 0 || result.restrictedReasons.length > 0)">
      <v-alert v-if="result.unavailableReasons.length > 0" type="info" variant="tonal" icon="mdi-calendar-remove-outline" class="rounded-xl pa-5 border-thin mb-4">
        <div class="text-title-large font-weight-bold mb-2">Sem turma cadastrada para este período ainda</div>
        <div class="text-body-large mb-3">
          Normal para semestres futuros - só existem turmas cadastradas para o período atual ({{ dataService.getCurrentSemester() }}). Não é um conflito de horário.
        </div>
        <ul class="pl-5" :class="result.restrictedReasons.length > 0 ? '' : 'mb-4'">
          <li v-for="(reason, rIdx) in result.unavailableReasons" :key="rIdx" class="mb-2 text-body-large" style="white-space: pre-line;">
            {{ reason }}
          </li>
        </ul>
      </v-alert>
      <v-alert v-if="result.restrictedReasons.length > 0" type="warning" variant="tonal" icon="mdi-account-alert-outline" class="rounded-xl pa-5 border-thin">
        <div class="text-title-large font-weight-bold mb-2">Turma existe, mas restrita a outro currículo</div>
        <div class="text-body-large mb-3">
          Essas disciplinas têm turma aberta neste período, mas só para o outro currículo. Confirme no Portal do Aluno se também há vaga para o seu currículo:
        </div>
        <ul class="pl-5 mb-4">
          <li v-for="(reason, rIdx) in result.restrictedReasons" :key="rIdx" class="mb-2 text-body-large" style="white-space: pre-line;">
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
          {{ pinCount
            ? 'As turmas que você fixou não cabem juntas em nenhuma das grades mostradas.'
            : 'Todas as grades têm menos de 1h para trocar de câmpus.' }}
        </div>
        <div class="d-flex flex-wrap ga-2">
          <v-btn v-if="pinCount" color="primary" variant="flat" prepend-icon="mdi-pin-off" class="text-none font-weight-bold rounded-lg" @click="clearPins">
            Limpar turmas fixadas
          </v-btn>
          <v-btn v-if="filters.avoidTightCampus && hasTightCampus" color="primary" :variant="pinCount ? 'tonal' : 'flat'" prepend-icon="mdi-bus" class="text-none font-weight-bold rounded-lg" @click="filters.avoidTightCampus = false">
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

    <template v-else-if="allScheduleOptions.length > 0">
      <div class="toolbar">
        <v-select
          v-model="filters.sortBy"
          :items="SORT_OPTIONS"
          label="Ordenar por"
          density="compact"
          variant="outlined"
          bg-color="surface"
          hide-details
          class="sort"
        ></v-select>

        <v-menu :close-on-content-click="false" max-width="420">
          <template #activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" variant="outlined" height="40" color="primary" prepend-icon="mdi-pin-outline" append-icon="mdi-chevron-down" class="text-none font-weight-bold">Fixar turmas</v-btn>
          </template>
          <v-card class="rounded-xl pa-4" width="400" max-width="100%">
            <p class="text-body-medium text-medium-emphasis mt-0 mb-3">Só aparecem as grades com as turmas que você escolher aqui.</p>
            <v-select
              v-for="course in pinnableCourses"
              :key="course.code"
              :model-value="pins[course.code] || null"
              :items="course.sections"
              :label="course.name"
              :item-props="({ subtitle }) => ({ subtitle })"
              placeholder="Qualquer turma"
              persistent-placeholder
              clearable
              density="compact"
              variant="outlined"
              hide-details
              class="mb-3"
              @update:model-value="setPin(course.code, $event)"
            ></v-select>
          </v-card>
        </v-menu>

        <v-chip v-for="(section, code) in pins" :key="code" color="primary" variant="flat" prepend-icon="mdi-pin" closable :close-label="`Desafixar ${courseName(code)}`" class="pin font-weight-medium" @click:close="setPin(code, null)">
          {{ courseName(code) }}: {{ section }}
        </v-chip>

        <v-checkbox
          v-if="hasTightCampus"
          v-model="filters.avoidTightCampus"
          color="primary"
          density="compact"
          hide-details
          label="Pelo menos 1h para trocar de câmpus"
          class="flex-grow-0"
        ></v-checkbox>
      </div>

      <v-alert v-if="compareBase" type="info" variant="tonal" icon="mdi-compare-horizontal" class="mb-4 rounded-lg">
        <div class="d-flex align-center justify-space-between flex-wrap ga-2">
          <span class="font-weight-medium">Escolha na lista a opção para comparar com a Opção {{ optionNumber(compareBase) }}.</span>
          <v-btn size="small" variant="text" class="font-weight-bold" @click="compareBase = null">Cancelar</v-btn>
        </div>
      </v-alert>

      <div class="results" :class="{ 'results-mobile': mobile }">
        <div ref="optionsListRef" class="options-list" role="group" aria-label="Opções de grade">
          <button
            v-for="({ option, days, gaps, campuses, sections }, index) in thumbs"
            :key="index"
            type="button"
            class="option-thumb rounded-lg"
            :class="{ 'option-thumb-current': option === currentOption }"
            :aria-pressed="option === currentOption"
            @click="selectOption(option)"
          >
            <strong class="d-block text-body-medium font-weight-bold mb-1">Opção {{ index + 1 }}</strong>
            <ScheduleThumb :items="option.items" :colors="colors" :scale="thumbScale" />
            <span class="d-flex flex-wrap ga-1 mt-2">
              <CampusChip v-for="campus in campuses" :key="campus" :campus="campus" size="x-small" />
            </span>
            <span class="d-block text-body-small mt-1">{{ days }}</span>
            <span class="d-block text-body-small text-medium-emphasis">{{ gaps }}</span>
            <span class="d-flex flex-wrap ga-1 text-body-small">
              Turmas:
              <strong v-for="item in sections" :key="item.course_code" :class="`text-${colors[item.course_code]}`" :title="item.course_name">{{ item.section_code }}</strong>
            </span>
          </button>
        </div>

        <section class="current-option rounded-xl" :aria-label="`Opção ${optionNumber(currentOption)}`">
          <div class="d-flex align-center justify-space-between flex-wrap ga-2">
            <h2 class="text-title-large font-weight-bold my-0">Opção {{ optionNumber(currentOption) }}</h2>
            <div class="d-flex align-center flex-wrap ga-2">
              <v-btn color="primary" variant="flat" prepend-icon="mdi-bookmark-plus-outline" class="text-none font-weight-bold" @click="saveScheduleOption(currentOption)">Salvar grade</v-btn>
              <v-btn color="primary" variant="tonal" prepend-icon="mdi-star-plus-outline" class="text-none font-weight-bold" @click="electivesModalRef.open(currentOption)">Eletivas que cabem</v-btn>
              <v-menu>
                <template #activator="{ props: menuProps }">
                  <v-btn v-bind="menuProps" variant="text" color="primary" append-icon="mdi-chevron-down" class="text-none font-weight-bold">Mais</v-btn>
                </template>
                <v-list>
                  <v-list-item prepend-icon="mdi-file-pdf-box" title="Salvar em PDF" @click="printSchedule(currentOption.items)"></v-list-item>
                  <v-list-item prepend-icon="mdi-calendar-export-outline" title="Levar para a agenda (.ics)" @click="icsDialogRef.open(currentOption.items)"></v-list-item>
                  <v-list-item v-if="scheduleOptions.length > 1" prepend-icon="mdi-compare-horizontal" title="Comparar com outra opção" @click="compareBase = currentOption"></v-list-item>
                </v-list>
              </v-menu>
            </div>
          </div>
          <p class="text-body-medium text-medium-emphasis mt-1 mb-3">{{ statsText(currentOption.items) }}</p>
          <p v-if="currentOption.skipped.length" class="text-body-medium text-warning font-weight-medium mt-0 mb-3">
            Não coube: {{ currentOption.skipped.map(course => course.name || course.code).join(', ') }}
          </p>
          <ScheduleCalendar
            v-model:view-mode="scheduleViewMode"
            v-model:day="selectedTimelineDay"
            :items="currentOption.items"
            :colors="colors"
            :fixed-sections="pins"
            @remove-elective="removeElectiveFromSchedule(currentOption, $event)"
            @toggle-pin="togglePin"
          />
        </section>
      </div>
    </template>

    <ElectiveSuggestionsModal ref="electivesModalRef" @add-section="onAddElectiveSection" />

    <v-dialog v-model="compareOpen" max-width="1600" scrollable>
      <v-card class="rounded-xl">
        <v-card-title class="d-flex align-center justify-space-between pa-4">
          <span class="text-title-large font-weight-bold">Comparar opções</span>
          <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="compareOpen = false"></v-btn>
        </v-card-title>
        <v-card-text class="pa-4 pt-0">
          <v-row>
            <v-col v-for="option in [compareBase, compareWith].filter(Boolean)" :key="optionNumber(option)" cols="12" md="6">
              <div class="text-title-medium font-weight-bold">Opção {{ optionNumber(option) }}</div>
              <p class="text-body-small text-medium-emphasis mt-0 mb-2">{{ statsText(option.items) }}</p>
              <ScheduleCalendar :items="option.items" :colors="colors" compact />
            </v-col>
          </v-row>
        </v-card-text>
      </v-card>
    </v-dialog>

    <IcsDialog ref="icsDialogRef" />
  </div>
</template>

<style scoped>
.page {
  max-width: 1500px;
  margin: 0 auto;
}
.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 16px;
}
.sort {
  flex: 1 1 170px;
  max-width: 220px;
}
.pin {
  max-width: 100%;
}
.current-option {
  min-width: 0;
  padding: 16px;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.16);
}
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
  color: inherit;
  cursor: pointer;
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
</style>

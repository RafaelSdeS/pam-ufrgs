<script setup>
// Escolha das disciplinas, com o resultado ao lado: a cada mudança, a tela conta as grades possíveis
// ou diz o que impede (services/scheduleOptionsService.js).
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useDisplay } from 'vuetify'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { MAX_OPTIONS, pageFilters, scheduleOptionsService } from '../services/scheduleOptionsService'
import { campusDays, courseColors, formatDuration, layoutSchedule, scheduleStats, sectionToItems, SHIFTS } from '../utils/schedule'
import { matchCourse } from '../utils/searchUtils'
import CampusChip from '../components/CampusChip.vue'
import CoursePreferencesDialog from '../components/CoursePreferencesDialog.vue'
import ScheduleThumb from '../components/ScheduleThumb.vue'
import TimeBlocksDialog from '../components/TimeBlocksDialog.vue'

const emit = defineEmits(['go-generate-schedule'])

const { mdAndUp } = useDisplay()
const semester = dataService.getCurrentSemester()

// --- Disciplinas oferecidas ---

const groupBy = (list, keyOf) => list.reduce((map, item) => map.set(keyOf(item), [...(map.get(keyOf(item)) || []), item]), new Map())
const sectionsByCode = groupBy(dataService.getOfferedTurmas(), section => section.course_code)
const semesterByCode = new Map(curriculumService.getCurriculumSubjects(curriculumService.getSelectedCourse()).map(s => [s.code, s.semester]))
const eligibleCodes = new Set(dataService.getEligibleCourses().map(course => course.code))
const hasHistory = dataService.getCompletedCourses().length > 0

const offered = dataService.getAllCourses().filter(course => sectionsByCode.has(course.code)).map(course => {
  const sections = sectionsByCode.get(course.code)
  return {
    course,
    isEligible: eligibleCodes.has(course.code),
    semester: semesterByCode.get(course.code),
    details: `${course.code} · ${course.credits} créditos · ${sections.length} turma${sections.length === 1 ? '' : 's'}`,
    campuses: campusDays(sections.flatMap(section => sectionToItems(section, {}))).map(({ campus }) => campus),
    observation: dataService.getCourseObservation(course.code)
  }
})

const search = ref('')
const show = ref('eligible')
const eligibleCount = offered.filter(row => row.isEligible).length

const groups = computed(() => {
  const rows = offered.filter(row => (show.value === 'all' || row.isEligible) && matchCourse(row.course, search.value))
  return [...groupBy(rows, row => row.semester ?? Infinity)].sort(([a], [b]) => a - b).map(([semester, rows]) => ({
    title: semester === Infinity ? 'Eletivas' : `${semester}º semestre`,
    rows
  }))
})

// --- Escolhas do aluno, gravadas a cada mudança ---

const courses = ref(dataService.getDesiredCourses())
const selectedCodes = computed(() => new Set(courses.value.map(course => course.code)))
const credits = computed(() => dataService.getScheduleTotalCredits([...selectedCodes.value]))

const restrictions = ref(dataService.getRestrictions())

function saveCourses(list) {
  courses.value = list
  dataService.saveDesiredCourses(list)
  scheduleUpdate()
}

function saveRestrictions(list) {
  restrictions.value = list
  dataService.saveRestrictions(list)
  scheduleUpdate()
}

const toggleCourse = course => saveCourses(selectedCodes.value.has(course.code)
  ? courses.value.filter(c => c.code !== course.code)
  : [...courses.value, course])

// Troca só as restrições de um tipo (e, se for o caso, de uma disciplina).
const replaceRestrictions = (isReplaced, added) => saveRestrictions([...restrictions.value.filter(r => !isReplaced(r)), ...added])

const isBlock = r => r.restriction_type === 'hard_block'
const blocks = computed({
  get: () => restrictions.value.filter(isBlock),
  set: list => replaceRestrictions(isBlock, list)
})

const isShift = r => r.restriction_type === 'preferred_window'
const preferredShifts = computed({
  get: () => SHIFTS.filter(shift => restrictions.value.some(r => isShift(r) && r.start_time === shift.start_time)).map(shift => shift.value),
  set: values => replaceRestrictions(isShift, SHIFTS.filter(shift => values.includes(shift.value))
    .map(({ value, start_time, end_time }) => ({ id: `turno-${value}`, restriction_type: 'preferred_window', start_time, end_time })))
})

const professorsOf = code => restrictions.value
  .filter(r => r.restriction_type === 'professor_preference' && r.course_id === code)
  .sort((a, b) => (a.preference_order || 1) - (b.preference_order || 1))
  .map(r => r.preferred_professor)

const blocksOpen = ref(false)
const preferencesOpen = ref(false)
const editingCode = ref(null)
const editingCourse = computed(() => courses.value.find(course => course.code === editingCode.value) || null)

function openPreferences(course) {
  editingCode.value = course.code
  preferencesOpen.value = true
}

const editingOptional = computed({
  get: () => Boolean(editingCourse.value?.optional),
  set: optional => saveCourses(courses.value.map(course => course.code === editingCode.value ? { ...course, optional } : course))
})
const editingProfessors = computed({
  get: () => professorsOf(editingCode.value),
  set: names => replaceRestrictions(
    r => r.restriction_type === 'professor_preference' && r.course_id === editingCode.value,
    names.map((name, i) => ({
      id: `professor-${editingCode.value}-${i + 1}`,
      restriction_type: 'professor_preference',
      course_id: editingCode.value,
      preferred_professor: name,
      preference_order: i + 1
    }))
  )
})

// A lista foi trocada pelas disciplinas de um semestre da previsão; o aluno pode voltar à dele.
const showPreviewBanner = ref(dataService.hasDesiredCoursesBackup())
function restoreDesiredCourses() {
  dataService.restoreDesiredCoursesBackup()
  showPreviewBanner.value = false
  saveCourses(dataService.getDesiredCourses())
}

// --- Resultado ao vivo ---

const result = shallowRef(scheduleOptionsService.generate())
let timer
// Um instante depois do clique: explicar um conflito pode levar alguns décimos de segundo.
function scheduleUpdate() {
  clearTimeout(timer)
  timer = setTimeout(() => { result.value = scheduleOptionsService.generate(courses.value, restrictions.value) }, 120)
}
onUnmounted(() => clearTimeout(timer))

const outcome = computed(() => {
  const { options, conflictReasons, unavailableReasons, restrictedReasons } = result.value
  if (options.length === 0) {
    const reasons = [...conflictReasons, ...unavailableReasons, ...restrictedReasons]
    return {
      count: 0,
      // A primeira linha diz o problema; as outras, os horários.
      reasons: reasons.slice(0, 3).map(reason => ({ text: reason.split('\n')[0], times: reason.split('\n').slice(1).join('\n') })),
      moreReasons: Math.max(0, reasons.length - 3)
    }
  }
  const filtered = scheduleOptionsService.filter(options, pageFilters)
  const best = filtered[0] || options[0]
  const { activeDays, gapMinutes } = scheduleStats(best.items)
  return {
    count: options.length,
    button: filtered.length === 0
      ? 'Ajustar filtros'
      : `Ver ${filtered.length >= MAX_OPTIONS ? 'as melhores grades' : filtered.length === 1 ? '1 grade' : `${filtered.length} grades`}`,
    blockedByFilters: filtered.length > 0 ? null
      : Object.keys(scheduleOptionsService.activePins(options, pageFilters)).length > 0 ? 'As turmas que você fixou não cabem juntas em nenhuma grade.'
        : 'Todas as grades têm menos de 1h para trocar de câmpus.',
    best: best.items,
    stats: `${activeDays} dia${activeDays === 1 ? '' : 's'} de aula, ${gapMinutes ? `${formatDuration(gapMinutes)} de janelas` : 'sem janelas'}`,
    campuses: campusDays(best.items),
    skipped: best.skipped
  }
})
// As mesmas cores da página do resultado.
const colors = computed(() => courseColors(result.value.options.flatMap(option => option.items)))

const summaryText = computed(() => `${courses.value.length} disciplina${courses.value.length === 1 ? '' : 's'}, ${credits.value} créditos`)
const panelRef = ref(null)
const scrollToPanel = () => panelRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
</script>

<template>
  <div class="page">
    <v-alert v-if="showPreviewBanner" type="info" variant="tonal" class="mb-4 rounded-lg">
      <div class="d-flex align-center justify-space-between flex-wrap ga-2">
        <span>Estas são as disciplinas de um semestre da sua previsão. A sua lista está guardada.</span>
        <v-btn size="small" variant="flat" color="primary" class="font-weight-bold" @click="restoreDesiredCourses">Voltar à minha lista</v-btn>
      </div>
    </v-alert>

    <div class="d-flex align-center flex-wrap ga-3 mb-4">
      <h1 class="text-headline-large font-weight-bold">Monte sua grade</h1>
      <v-chip color="primary" variant="tonal" class="font-weight-bold">{{ semester }}</v-chip>
    </div>

    <div class="columns" :class="{ 'columns-wide': mdAndUp }">
      <!-- Disciplinas -->
      <section class="courses" aria-label="Disciplinas oferecidas">
        <div class="d-flex flex-wrap align-center ga-3 mb-2">
          <v-text-field
            v-model="search"
            label="Buscar por nome ou código"
            prepend-inner-icon="mdi-magnify"
            variant="outlined"
            density="compact"
            clearable
            hide-details
            bg-color="surface"
            class="search"
          ></v-text-field>
          <v-btn-toggle v-model="show" mandatory color="primary" variant="outlined" density="comfortable" class="show-toggle">
            <v-btn value="eligible" class="text-none font-weight-bold">Posso cursar ({{ eligibleCount }})</v-btn>
            <v-btn value="all" class="text-none font-weight-bold">Todas ({{ offered.length }})</v-btn>
          </v-btn-toggle>
        </div>
        <p v-if="show === 'eligible' && !hasHistory" class="text-body-small text-medium-emphasis mb-2">
          Você ainda não marcou o que já concluiu, então aqui só aparecem as disciplinas sem pré-requisito.
        </p>

        <div v-for="group in groups" :key="group.title" class="mb-4">
          <h2 class="text-title-medium font-weight-bold mb-2 mt-4">{{ group.title }}</h2>
          <div class="course-grid">
            <label
              v-for="{ course, details, campuses, observation } in group.rows"
              :key="course.code"
              class="course rounded-lg"
              :class="{ 'course-on': selectedCodes.has(course.code) }"
            >
              <v-checkbox-btn
                :model-value="selectedCodes.has(course.code)"
                color="primary"
                density="compact"
                class="course-check"
                @update:model-value="toggleCourse(course)"
              ></v-checkbox-btn>
              <span class="course-text">
                <span class="font-weight-bold text-body-medium">{{ course.name }}</span>
                <span class="d-block text-body-small text-medium-emphasis">{{ details }}</span>
                <span class="d-flex flex-wrap align-center ga-1 mt-1">
                  <CampusChip v-for="campus in campuses" :key="campus" :campus="campus" size="x-small" />
                  <v-chip v-if="observation" size="x-small" color="warning" variant="tonal" prepend-icon="mdi-information-outline" @click.prevent>
                    Observação
                    <v-tooltip activator="parent" location="top" max-width="450" open-on-click>
                      <span class="observation">{{ observation }}</span>
                    </v-tooltip>
                  </v-chip>
                </span>
              </span>
            </label>
          </div>
        </div>
        <p v-if="groups.length === 0" class="text-body-medium text-medium-emphasis py-6">
          Nenhuma disciplina encontrada{{ show === 'eligible' ? ' entre as que você pode cursar. Procure em "Todas".' : '.' }}
        </p>
      </section>

      <!-- Sua grade -->
      <aside ref="panelRef" class="panel rounded-xl" aria-label="Sua grade">
        <div class="panel-body">
          <h2 class="text-title-large font-weight-bold my-0">Sua grade</h2>
          <p v-if="courses.length === 0" class="text-body-medium text-medium-emphasis mt-1 mb-4">
            Marque as disciplinas que você quer cursar. As grades possíveis aparecem aqui na hora.
          </p>
          <template v-else>
            <p class="text-body-medium text-medium-emphasis mt-0 mb-2">{{ summaryText }}</p>
            <ul class="chosen">
              <li v-for="course in courses" :key="course.code">
                <span class="chosen-color" :style="{ backgroundColor: colors[course.code] ? `rgb(var(--v-theme-${colors[course.code]}))` : undefined }"></span>
                <span class="chosen-text">
                  <span class="text-body-medium font-weight-medium">{{ course.name }}</span>
                  <span v-if="course.optional || professorsOf(course.code).length" class="d-block text-body-small text-medium-emphasis">
                    {{ [course.optional && 'Opcional', professorsOf(course.code)[0]].filter(Boolean).join(' · ') }}
                  </span>
                </span>
                <v-btn icon="mdi-tune-variant" variant="text" size="small" density="comfortable" color="primary" :aria-label="`Professores e opções de ${course.name}`" title="Professores, turmas e opcional" @click="openPreferences(course)"></v-btn>
                <v-btn icon="mdi-close" variant="text" size="small" density="comfortable" :aria-label="`Tirar ${course.name}`" title="Tirar da lista" @click="toggleCourse(course)"></v-btn>
              </li>
            </ul>
          </template>

          <div class="preferences">
            <span class="text-body-medium font-weight-bold" title="As grades com mais aulas nesses turnos aparecem primeiro. Nenhuma turma é descartada.">Prefiro aulas de</span>
            <v-chip-group v-model="preferredShifts" multiple class="pa-0">
              <v-chip v-for="shift in SHIFTS" :key="shift.value" :value="shift.value" size="small" color="primary" variant="outlined" filter class="font-weight-bold my-0">{{ shift.title.toLowerCase() }}</v-chip>
            </v-chip-group>
          </div>
          <v-btn block variant="tonal" :color="blocks.length ? 'error' : 'primary'" prepend-icon="mdi-calendar-remove" class="text-none font-weight-bold" @click="blocksOpen = true">
            {{ blocks.length ? `${blocks.length} horário${blocks.length === 1 ? '' : 's'} bloqueado${blocks.length === 1 ? '' : 's'}` : 'Bloquear horários em que não posso' }}
          </v-btn>

          <div v-if="courses.length" class="mt-4" aria-live="polite">
            <template v-if="outcome.count">
              <v-alert v-if="outcome.blockedByFilters" type="warning" variant="tonal" density="compact" class="mb-3 text-body-medium">
                {{ outcome.blockedByFilters }}
              </v-alert>
              <div class="text-body-medium font-weight-bold mb-2">Melhor opção</div>
              <ScheduleThumb :items="outcome.best" :colors="colors" :scale="layoutSchedule(outcome.best)" day-names />
              <div class="text-body-small text-medium-emphasis mt-2">{{ outcome.stats }}</div>
              <div class="d-flex flex-wrap ga-1 mt-2">
                <CampusChip
                  v-for="{ campus, days } in outcome.campuses"
                  :key="campus"
                  :campus="campus"
                  :days="outcome.campuses.length > 1 ? days.map(day => day.slice(0, 3).toLowerCase()).join(', ') : 'todas as aulas'"
                />
              </div>
              <div v-if="outcome.skipped.length" class="text-body-small text-warning font-weight-medium mt-2">
                Não coube: {{ outcome.skipped.map(course => course.name).join(', ') }}
              </div>
            </template>
            <v-alert v-else type="warning" :icon="false" variant="tonal" density="compact" class="text-body-medium">
              <div class="font-weight-bold mb-1">Não dá para montar a grade</div>
              <div v-for="{ text, times } in outcome.reasons" :key="text" class="reason">
                {{ text }}
                <details v-if="times">
                  <summary>Ver horários</summary>
                  <span class="observation">{{ times }}</span>
                </details>
              </div>
              <p v-if="outcome.moreReasons" class="my-0">E mais {{ outcome.moreReasons }} motivo(s).</p>
            </v-alert>
          </div>
        </div>

        <div v-if="mdAndUp" class="panel-footer">
          <v-btn block size="large" color="primary" variant="flat" append-icon="mdi-arrow-right" class="text-none font-weight-bold" :disabled="!outcome.count" @click="emit('go-generate-schedule')">
            {{ outcome.button || 'Ver grades' }}
          </v-btn>
        </div>
      </aside>
    </div>

    <!-- No celular, o resumo e o botão ficam sempre à mão -->
    <div v-if="!mdAndUp" class="bottom-bar">
      <button type="button" class="plain-button bottom-summary" @click="scrollToPanel">
        <strong class="d-block text-body-medium font-weight-bold">{{ summaryText }}</strong>
        <span class="text-body-small" :class="courses.length && !outcome.count ? 'text-warning font-weight-bold' : 'text-medium-emphasis'">
          {{ courses.length && !outcome.count ? 'Não dá para montar: ver por quê' : 'Ver escolhas e preferências' }}
        </span>
      </button>
      <v-btn color="primary" variant="flat" size="large" class="text-none font-weight-bold" :disabled="!outcome.count" @click="emit('go-generate-schedule')">
        {{ outcome.button || 'Ver grades' }}
      </v-btn>
    </div>

    <TimeBlocksDialog v-model="blocksOpen" v-model:blocks="blocks" />
    <CoursePreferencesDialog
      v-model="preferencesOpen"
      v-model:optional="editingOptional"
      v-model:professors="editingProfessors"
      :course="editingCourse"
      :sections="sectionsByCode.get(editingCode) || []"
    />
  </div>
</template>

<style scoped>
.page {
  max-width: 1400px;
  margin: 0 auto;
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.columns-wide {
  grid-template-columns: minmax(0, 1fr) 340px;
}
.search {
  flex: 1 1 220px;
}
.show-toggle {
  background-color: rgb(var(--v-theme-surface));
}

.course-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(270px, 100%), 1fr));
  gap: 8px;
}
.course {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  cursor: pointer;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.16);
}
.course:hover {
  border-color: rgb(var(--v-theme-primary));
}
.course-on {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 1px rgb(var(--v-theme-primary));
}
.course:has(:focus-visible) {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}
.course-check {
  flex: 0 0 auto;
  align-self: flex-start;
  margin: -2px 0 0 -6px;
}
.course-text {
  min-width: 0;
}
.observation {
  white-space: pre-line;
}
.reason {
  margin-bottom: 8px;
}
.reason summary {
  font-weight: 700;
  cursor: pointer;
}

.panel {
  scroll-margin-top: 80px;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.16);
}
.panel-body {
  padding: 16px;
}
/* No computador, o painel acompanha a rolagem e o botão nunca sai da tela. */
.columns-wide .panel {
  position: sticky;
  top: 84px;
  max-height: calc(100vh - 170px);
  display: flex;
  flex-direction: column;
}
.columns-wide .panel-body {
  overflow-y: auto;
}
.panel-footer {
  padding: 12px 16px 16px;
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
}
.chosen {
  margin: 0;
  padding: 0;
  list-style: none;
}
.chosen li {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 0;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.1);
}
.chosen-color {
  flex: 0 0 4px;
  align-self: stretch;
  border-radius: 2px;
  background-color: rgba(var(--v-theme-on-surface), 0.2);
}
.chosen-text {
  flex: 1;
  min-width: 0;
  padding-left: 6px;
  line-height: 1.3;
}
.preferences {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin: 16px 0 12px;
}

.bottom-bar {
  position: sticky;
  bottom: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 16px -16px -16px;
  padding: 10px 16px;
  background-color: rgb(var(--v-theme-surface));
  border-top: 1px solid rgba(var(--v-border-color), 0.2);
  box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.08);
}
.bottom-summary {
  min-width: 0;
  text-align: start;
}
</style>

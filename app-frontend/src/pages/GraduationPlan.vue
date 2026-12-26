<script setup>
import { ref, computed, onMounted, onUnmounted, watch, reactive } from 'vue'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { showSnackbar } from '../composables/useSnackbar'
import { printPlan } from '../utils/planPdf'
import { completeElectives, completionMessage, getElectiveCandidates, getProgressAt, getSemesterCards, isPlanStale, makeScheduleCheck, regeneratePlan, resolveSubject, semesterLabel, simulateFailure, sumPlanCredits } from '../services/planService'
import { scheduleGeneratorService } from '../services/scheduleGeneratorService'
import { pendingRequirements } from '../utils/requirements'
import { getCourseDifficulty, getDifficultyLabel, getDifficultyColor } from '../data/courseDifficulty'
import { getCourseCampus } from '../data/courseCampus'
import EntrySemesterPrompt from '../components/EntrySemesterPrompt.vue'
import ElectivePickerDialog from '../components/ElectivePickerDialog.vue'
import SyllabusDialog from '../components/SyllabusDialog.vue'
import GeneratedSchedule from './GeneratedSchedule.vue'

const emit = defineEmits(['change-page'])

const selectedCourse = curriculumService.selectedCourseRef
const creditLimit = ref(24)
const semesters = ref([]) // array of arrays of course codes (or "ELETIVA-<credits>" placeholders)
const semesterCreditLimits = ref({}) // mapa esparso { semIndex: limite } para semestres com limite customizado
const unscheduled = ref([])
const staleNotice = ref(false)
const postponedBySemester = ref([]) // paralelo a semesters.value - só preenchido pelo próprio recálculo, não persistido
const frozenCourses = ref({}) // mapa { courseCode: semesterIndex } para cursos congelados a semestres

const planStart = ref(dataService.getPlanStart())
const planStartOptions = computed(() => {
  const current = dataService.getCurrentSemester()
  return [...new Set([current, semesterLabel(current, 1), planStart.value])].sort()
})

const planPrefs = reactive(dataService.getPlanPreferences())

// O que está escolhido nas opções, para ler sem abrir o painel.
const optionsSummary = computed(() => [
  `${creditLimit.value || '?'} créditos por semestre`,
  `a partir de ${planStart.value}`,
  planPrefs.avoidScheduleConflicts && 'sem conflitos de horário',
  planPrefs.groupByCampus && 'agrupando por câmpus',
  planPrefs.limitHardSubjects && `até ${planPrefs.maxHardSubjects} difíceis por semestre`
].filter(Boolean).join(', '))

function loadPlanPrefs() {
  Object.assign(planPrefs, dataService.getPlanPreferences())
}
watch(planPrefs, () => dataService.savePlanPreferences({ ...planPrefs }), { deep: true })

function effectiveLimit(semIndex) {
  const override = semesterCreditLimits.value[semIndex]
  return override !== undefined ? override : creditLimit.value
}

const graduationRequirements = computed(() => curriculumService.getGraduationRequirements(selectedCourse.value))

const progress = computed(() => dataService.getProgress(selectedCourse.value))

// Explica por que o predictionService não conseguiu encaixar cada disciplina - sem isso o
// usuário só via "verifique os pré-requisitos", o que não cobre o caso (raro, mas real p/ ex.
// em ECP99001/TG-I-ECP) de bloqueio por limiar de créditos já cursados.
const unscheduledDetails = computed(() => unscheduled.value.map(s => ({
  code: s.code,
  name: s.name,
  reason: pendingRequirements(s, progress.value).join('; ') || 'pré-requisitos ainda não atendidos dentro do horizonte de planejamento'
})))

const pickerOpen = ref(false)
const pickerTarget = ref(null) // { semIndex, subjectIndex }

const pickerCandidates = computed(() => pickerOpen.value
  ? getElectiveCandidates(semesters.value, pickerTarget.value.semIndex, selectedCourse.value)
  : [])

function openPicker(semIndex, subjectIndex) {
  pickerTarget.value = { semIndex, subjectIndex }
  pickerOpen.value = true
}

function selectElective(course) {
  const { semIndex, subjectIndex } = pickerTarget.value
  semesters.value[semIndex][subjectIndex] = course.code
  persist()
  clearScheduleChecks()
  pickerOpen.value = false
}

// Só marca: a fixação vale no próximo recálculo, sem mexer no plano que está na tela.
function toggleFrozen(courseCode, semesterIndex) {
  const codeUpper = courseCode.toUpperCase()
  if (frozenCourses.value[codeUpper] === semesterIndex) {
    delete frozenCourses.value[codeUpper]
  } else {
    frozenCourses.value[codeUpper] = semesterIndex
  }
  persist()
}

function isFrozen(courseCode, semesterIndex) {
  return frozenCourses.value[courseCode.toUpperCase()] === semesterIndex
}

function persist() {
  dataService.saveGraduationPlan(semesters.value)
  dataService.saveCreditLimit(creditLimit.value)
  dataService.saveSemesterCreditLimits(semesterCreditLimits.value)
  dataService.saveFrozenCourses(frozenCourses.value)
}

function checkStale() {
  staleNotice.value = isPlanStale(semesters.value, selectedCourse.value)
}

// Cruza a previsão com as turmas realmente oferecidas hoje - a previsão em si só sabe de
// pré-requisitos/créditos, não de conflito de horário. Só é fidedigno para os semestres mais
// próximos, já que a oferta de turmas muda a cada semestre; por isso é uma checagem sob demanda
// (manual), não recalculada automaticamente a cada mudança do plano.
const scheduleChecks = reactive({})
const checkingSemIndex = ref(null)

function clearScheduleChecks() {
  Object.keys(scheduleChecks).forEach(k => delete scheduleChecks[k])
}

function checkSemesterSchedule(sem) {
  const courses = sem.subjects.filter(s => !s.isPlaceholder)
  if (courses.length === 0) return
  checkingSemIndex.value = sem.index
  // Adia o trabalho síncrono (pode levar até ~1.5s) um tick, só pra a barra de carregamento pintar antes.
  setTimeout(() => {
    const turmas = dataService.getOfferedTurmas(selectedCourse.value)
    const offeredCodes = new Set(turmas.map(t => t.course_code))
    const missing = courses.filter(c => !offeredCodes.has(c.code))
    if (missing.length > 0) {
      const restrictedCodes = dataService.getRestrictedCodes(selectedCourse.value)
      const restricted = missing.filter(c => restrictedCodes.has(c.code))
      const trulyMissing = missing.filter(c => !restrictedCodes.has(c.code))
      const parts = []
      if (trulyMissing.length > 0) {
        parts.push(`Ainda sem turma cadastrada para: ${trulyMissing.map(c => c.code).join(', ')}. Normal para semestres futuros - não é um conflito.`)
      }
      if (restricted.length > 0) {
        parts.push(`Tem turma neste período, mas só aberta para o outro currículo: ${restricted.map(c => c.code).join(', ')}. Confirme no Portal do Aluno se abre vaga para o seu currículo também.`)
      }
      scheduleChecks[sem.index] = { status: restricted.length > 0 ? 'restricted' : 'unavailable', detail: parts.join(' ') }
    } else {
      const results = scheduleGeneratorService.generateRankedSchedules({
        selectedCourses: courses,
        restrictions: dataService.getRestrictions(),
        turmas,
        limit: 1
      })
      scheduleChecks[sem.index] = results.length > 0
        ? { status: 'ok', detail: '' }
        : { status: 'conflict', detail: 'As turmas oferecidas colidem entre si ou com suas restrições de horário salvas.' }
    }
    checkingSemIndex.value = null
  }, 0)
}

const CHECK_RESULTS = {
  ok: { label: 'Compatível com as turmas atuais', color: 'success', icon: 'mdi-check-circle' },
  unavailable: { label: 'Sem turma cadastrada ainda', color: 'secondary', icon: 'mdi-information' },
  restricted: { label: 'Turma restrita a outro currículo', color: 'warning', icon: 'mdi-alert' },
  conflict: { label: 'Conflito de horário nas turmas atuais', color: 'error', icon: 'mdi-alert-circle' }
}

function recalculate() {
  if (!creditLimit.value || creditLimit.value < 1) {
    showSnackbar('Informe um limite de créditos válido (mínimo 1) antes de recalcular.', 'error')
    return
  }
  recalculateWithUndo(regenerateAll)
}

function regenerateAll() {
  semesterCreditLimits.value = {}
  regenerateFrom(0)
  staleNotice.value = false
}

// Recalcular descarta os ajustes manuais do plano, então o aviso permite voltar atrás.
function recalculateWithUndo(regenerate) {
  const refs = [semesters, semesterCreditLimits, postponedBySemester, unscheduled]
  const previous = refs.map(r => r.value)
  regenerate()
  showSnackbar('Previsão recalculada.', 'success', () => {
    refs.forEach((r, i) => { r.value = previous[i] })
    persist()
    checkStale()
    clearScheduleChecks()
  })
}

// Recalcula só a partir de semIndex (inclusive) com um novo limite de créditos para esse
// semestre; os semestres anteriores ficam como estão, os seguintes usam o limite padrão.
function recalculateFrom(semIndex, newLimit) {
  recalculateWithUndo(() => {
    const previousLimits = Object.entries(semesterCreditLimits.value).filter(([index]) => Number(index) < semIndex)
    semesterCreditLimits.value = { ...Object.fromEntries(previousLimits), [semIndex]: newLimit }
    regenerateFrom(semIndex, newLimit)
  })
}

const planOptions = computed(() => ({
  creditLimit: creditLimit.value,
  preferences: planPrefs,
  frozenCourses: frozenCourses.value
}))

function regenerateFrom(semIndex, firstSemesterCreditLimit = null) {
  const result = regeneratePlan(semesters.value, semIndex, selectedCourse.value, {
    ...planOptions.value,
    firstSemesterCreditLimit,
    canAdd: planPrefs.avoidScheduleConflicts ? makeScheduleCheck(selectedCourse.value) : null
  })
  semesters.value = result.semesters
  postponedBySemester.value = [...postponedBySemester.value.slice(0, semIndex), ...result.postponed]
  unscheduled.value = result.unscheduled
  persist()
  checkStale()
  clearScheduleChecks()
}

function autoCompleteElectives() {
  const { semesters: completed, found, replaced, blockedBySchedule } = completeElectives(semesters.value, selectedCourse.value, planPrefs)
  if (found > 0) {
    semesters.value = completed
    persist()
    clearScheduleChecks()
  }
  showSnackbar(...completionMessage(found, replaced, blockedBySchedule))
}

function loadOrGenerate() {
  clearScheduleChecks()
  creditLimit.value = dataService.getCreditLimit()
  semesterCreditLimits.value = dataService.getSemesterCreditLimits()
  frozenCourses.value = dataService.getFrozenCourses()
  planStart.value = dataService.getPlanStart()
  loadPlanPrefs()
  const saved = dataService.getGraduationPlan()
  if (saved && saved.length) {
    semesters.value = saved
    unscheduled.value = []
    postponedBySemester.value = []
    checkStale()
  } else {
    regenerateAll()
  }
}

onMounted(loadOrGenerate)
watch(selectedCourse, loadOrGenerate)

const semesterCards = computed(() => getSemesterCards(semesters.value, selectedCourse.value))

const planCredits = computed(() => sumPlanCredits(semesterCards.value))

// Com disciplina de fora, o plano não vai até a formatura.
const graduationSemester = computed(() => semesters.value.length && !staleNotice.value && !unscheduled.value.length
  ? semesterLabel(planStart.value, semesters.value.length - 1)
  : null)

const failedCode = ref(null)
const failureOptions = computed(() => semesterCards.value.flatMap(sem => sem.subjects
  .filter(s => !s.isPlaceholder)
  .map(s => ({ title: `${s.code} - ${s.name} (${semesterLabel(planStart.value, sem.index)})`, value: s.code }))))
const failure = computed(() => failureOptions.value.some(o => o.value === failedCode.value)
  ? simulateFailure(semesters.value, failedCode.value, selectedCourse.value, planOptions.value)
  : null)

// Percorre o plano em ordem, acumulando o que já teria sido "concluído" até cada semestre,
// e sinaliza disciplinas que não estariam disponíveis ali - útil depois de mover algo manualmente.
const violationSet = computed(() => new Set(semesters.value.flatMap((codes, semIndex) => {
  const start = getProgressAt(semesters.value, semIndex, selectedCourse.value)
  return codes
    .filter(code => start.completed.has(code) || pendingRequirements(resolveSubject(code, selectedCourse.value), start).length > 0)
    .map(code => `${semIndex}:${code}`)
})))

function saveCurrentPlan() {
  const name = `Previsão (${semesters.value.length} semestres) - ${new Date().toLocaleDateString('pt-BR')}`
  dataService.saveSavedGraduationPlans([...dataService.getSavedGraduationPlans(), {
    id: Date.now() + Math.random(),
    name,
    createdAt: new Date().toISOString(),
    ...currentPlan.value,
    preferenceTags: { ...planPrefs }
  }])
  showSnackbar(`Previsão "${name}" salva com sucesso em 'Previsões Salvas'!`, 'success')
}

// No formato de Previsões Salvas, que é também o do PDF.
const currentPlan = computed(() => ({
  courseCode: selectedCourse.value,
  startSemester: planStart.value,
  semesters: semesters.value,
  creditLimit: creditLimit.value,
  semesterCreditLimits: semesterCreditLimits.value
}))

// targetIndex vai até semesters.length, que cria um semestre no fim.
function moveCourse(fromIndex, subjectIndex, targetIndex) {
  const code = semesters.value[fromIndex][subjectIndex]
  const next = semesters.value.map(sem => [...sem])
  next[fromIndex].splice(subjectIndex, 1)
  if (targetIndex >= next.length) next.push([])
  next[targetIndex].push(code)

  // Semestres vazios são removidos abaixo, o que desloca os índices dos seguintes -
  // remapeia os limites customizados e as fixadas para acompanhar seus semestres.
  const keptIndices = []
  next.forEach((sem, i) => { if (sem.length > 0) keptIndices.push(i) })
  const remappedLimits = {}
  keptIndices.forEach((oldIdx, newIdx) => {
    if (semesterCreditLimits.value[oldIdx] !== undefined) {
      remappedLimits[newIdx] = semesterCreditLimits.value[oldIdx]
    }
  })
  semesterCreditLimits.value = remappedLimits

  semesters.value = next.filter(sem => sem.length > 0)
  frozenCourses.value = Object.fromEntries(Object.keys(frozenCourses.value)
    .map(frozen => [frozen, semesters.value.findIndex(sem => sem.includes(frozen))])
    .filter(([, index]) => index >= 0))
  persist()
  checkStale()
  clearScheduleChecks()
}

const limitDialogOpen = ref(false)
const limitDialogSemIndex = ref(null)
const limitDialogValue = ref(24)

function openLimitDialog(semIndex) {
  limitDialogSemIndex.value = semIndex
  limitDialogValue.value = effectiveLimit(semIndex)
  limitDialogOpen.value = true
}

function applyLimitDialog() {
  if (limitDialogSemIndex.value === null || !limitDialogValue.value || limitDialogValue.value < 1) return
  recalculateFrom(limitDialogSemIndex.value, limitDialogValue.value)
  limitDialogOpen.value = false
}

const syllabusOpen = ref(false)
const syllabusSubject = ref(null)

function openSyllabus(subject) {
  if (subject.isPlaceholder) return
  syllabusSubject.value = subject
  syllabusOpen.value = true
}

const schedulePreviewOpen = ref(false)

// Fecha o modal restaurando a lista de "Disciplinas Desejadas" que foi temporariamente trocada
// pelas disciplinas do semestre - ver dataService.previewDesiredCourses/restoreDesiredCoursesBackup.
// Diferente do fluxo de navegação em GenerateSchedules.vue (que mostra um banner pra restaurar
// depois), aqui a troca é só enquanto o modal está aberto, então a restauração é automática.
watch(schedulePreviewOpen, (newVal) => {
  if (!newVal) dataService.restoreDesiredCoursesBackup()
})
// O botão Voltar do navegador troca de página com o modal aberto.
onUnmounted(() => dataService.restoreDesiredCoursesBackup())

function openSchedulePreview(sem) {
  // getDesiredCourses/saveDesiredCourses guardam objetos de disciplina completos (ver
  // GenerateSchedules.vue: item.course), não só o código - GeneratedSchedule.vue lê
  // course.name/course.code direto, daí precisar resolver o objeto aqui também.
  const courses = sem.subjects
    .filter(s => !s.isPlaceholder)
    .map(s => dataService.getCourseByCode(s.code) || { code: s.code, name: s.name, credits: s.credits })
  if (courses.length === 0) return
  dataService.previewDesiredCourses(courses)
  schedulePreviewOpen.value = true
}
</script>

<template>
  <v-container fluid class="pa-0">
    <v-card class="mb-6 rounded-xl border-thin shadow-premium bg-surface" elevation="1">
      <v-card-text class="pa-6">
        <div class="d-flex align-center ga-3 mb-1">
          <v-icon icon="mdi-calendar-check-outline" color="primary" size="x-large"></v-icon>
          <h1 class="text-headline-large font-weight-bold">Previsão de Formatura</h1>
        </div>
        <div class="text-body-large text-medium-emphasis mb-4">
          Planejamento semestre a semestre das disciplinas pendentes, respeitando pré-requisitos e limite de créditos.
        </div>
        <v-chip v-if="graduationSemester" color="success" variant="tonal" size="large" prepend-icon="mdi-school-outline" class="font-weight-bold mb-4">
          Formatura prevista: fim de {{ graduationSemester }}
        </v-chip>

        <div class="d-flex align-center flex-wrap ga-2 mb-4">
          <v-btn color="primary" variant="flat" class="rounded-lg font-weight-bold" prepend-icon="mdi-refresh" @click="recalculate">
            Recalcular Previsão
          </v-btn>
          <v-btn
            color="primary"
            variant="tonal"
            class="rounded-lg font-weight-bold"
            prepend-icon="mdi-auto-fix"
            :disabled="!semesterCards.length"
            title="Preencher automaticamente as eletivas com cursos elegíveis"
            @click="autoCompleteElectives"
          >
            Auto completar eletivas
          </v-btn>
          <v-btn
            color="success"
            variant="tonal"
            class="rounded-lg font-weight-bold"
            prepend-icon="mdi-bookmark-plus-outline"
            :disabled="!semesterCards.length"
            @click="saveCurrentPlan"
          >
            Salvar Previsão
          </v-btn>
          <v-menu>
            <template v-slot:activator="{ props }">
              <v-btn v-bind="props" variant="text" class="rounded-lg font-weight-bold" append-icon="mdi-chevron-down">Mais</v-btn>
            </template>
            <v-list density="compact">
              <v-list-item prepend-icon="mdi-file-pdf-box" title="Exportar PDF" :disabled="!semesterCards.length" @click="printPlan(currentPlan)"></v-list-item>
              <v-list-item prepend-icon="mdi-bookmark-multiple-outline" title="Previsões Salvas" @click="emit('change-page', 'saved_graduation_plans')"></v-list-item>
              <v-list-item prepend-icon="mdi-sitemap" title="Atualizar disciplinas cursadas" @click="emit('change-page', 'curriculum')"></v-list-item>
            </v-list>
          </v-menu>
        </div>

        <v-expansion-panels>
          <v-expansion-panel class="rounded-lg border-thin" elevation="0">
            <v-expansion-panel-title>
              <div>
                <div class="text-title-small font-weight-bold">Opções da previsão</div>
                <div class="text-body-small text-medium-emphasis mt-1">{{ optionsSummary }}</div>
              </div>
            </v-expansion-panel-title>
            <v-expansion-panel-text>
              <div class="d-flex flex-wrap ga-4 mt-2 mb-2">
                <v-text-field
                  v-model.number="creditLimit"
                  type="number"
                  min="1"
                  label="Limite de créditos por semestre"
                  density="compact"
                  variant="outlined"
                  style="max-width: 260px; min-width: 220px"
                  hide-details
                ></v-text-field>
                <v-select
                  v-model="planStart"
                  :items="planStartOptions"
                  label="Começa em"
                  density="compact"
                  variant="outlined"
                  style="max-width: 140px; min-width: 140px"
                  hide-details
                  @update:model-value="dataService.savePlanStart($event)"
                ></v-select>
              </div>
              <v-checkbox v-model="planPrefs.avoidScheduleConflicts" label="Evitar conflitos de horário" density="compact" hide-details></v-checkbox>
              <div class="option-hint text-body-small text-medium-emphasis mb-1">
                Usa as turmas de {{ dataService.getCurrentSemester() }} e supõe que elas se repetem nos próximos semestres. Confirme no Portal do Aluno antes de se matricular.
              </div>
              <v-checkbox v-model="planPrefs.groupByCampus" label="Agrupar por câmpus" density="compact" hide-details></v-checkbox>
              <div class="d-flex align-center flex-wrap ga-4">
                <v-checkbox v-model="planPrefs.limitHardSubjects" label="Equilibrar disciplinas difíceis" density="compact" hide-details class="flex-grow-0"></v-checkbox>
                <v-select
                  v-if="planPrefs.limitHardSubjects"
                  v-model="planPrefs.maxHardSubjects"
                  :items="[1, 2, 3, 4, 5]"
                  label="Máx. de difíceis por semestre"
                  density="compact"
                  variant="outlined"
                  style="max-width: 240px; min-width: 240px"
                  hide-details
                ></v-select>
              </div>
              <v-checkbox v-model="planPrefs.avoidRestrictedElectives" label="Eletivas só com turma no seu currículo" density="compact" hide-details></v-checkbox>
              <div class="option-hint text-body-small text-medium-emphasis mb-3">
                Vale para “Auto completar eletivas”: ignora as que só têm turma aberta para outro currículo.
              </div>
              <div class="text-body-small font-weight-bold">Depois de mudar o limite ou as três primeiras opções, clique em “Recalcular Previsão”.</div>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-card-text>
    </v-card>

    <EntrySemesterPrompt @saved="emit('change-page', 'graduation_plan')" />

    <v-alert v-if="staleNotice" type="info" variant="tonal" class="mb-4" closable>
      Suas disciplinas cursadas ou dispensadas, ou as eletivas do curso, mudaram desde a última previsão. Clique em "Recalcular Previsão" para atualizar.
    </v-alert>

    <v-alert v-if="unscheduled.length" type="warning" variant="tonal" class="mb-4">
      <div class="font-weight-bold mb-1">Não foi possível posicionar {{ unscheduled.length }} disciplina(s):</div>
      <ul class="pl-4">
        <li v-for="d in unscheduledDetails" :key="d.code">
          <strong>{{ d.code }}</strong> ({{ d.name }}) — {{ d.reason }}
        </li>
      </ul>
    </v-alert>

    <v-card v-if="semesterCards.length === 0" class="rounded-xl pa-10 text-center border-thin bg-surface mb-6">
      <v-icon icon="mdi-party-popper" size="64" color="success" class="mb-4"></v-icon>
      <div class="text-headline-small font-weight-bold mb-2">Grade completa!</div>
      <div class="text-body-large text-medium-emphasis">
        Nenhuma disciplina obrigatória ou eletiva pendente — parabéns, sua grade está completa!
      </div>
    </v-card>

    <div v-else class="semester-row">
      <v-card v-for="sem in semesterCards" :key="sem.index" class="semester-card rounded-xl border-thin shadow-premium bg-surface">
        <v-card-title class="pa-4 border-bottom bg-surface-light d-flex align-center ga-3" style="white-space: normal; line-height: 1.4;">
          <v-avatar color="primary" variant="tonal" size="36" class="font-weight-bold flex-shrink-0">
            {{ sem.index + 1 }}
          </v-avatar>
          <div class="d-flex flex-column align-start flex-grow-1">
            <span class="text-title-medium font-weight-bold">{{ semesterLabel(planStart, sem.index) }}</span>
            <div class="d-flex flex-wrap ga-1 mt-1">
              <v-chip
                size="x-small"
                variant="tonal"
                class="font-weight-bold"
                :color="sem.totalCredits > effectiveLimit(sem.index) ? 'error' : 'primary'"
              >
                {{ sem.totalCredits }}/{{ effectiveLimit(sem.index) }} créditos
              </v-chip>
              <v-chip
                v-if="sem.difficultyCounts.dificil > 0"
                size="x-small"
                variant="tonal"
                :color="getDifficultyColor('dificil')"
                class="font-weight-bold"
              >
                {{ sem.difficultyCounts.dificil }} {{ getDifficultyLabel('dificil') }}
              </v-chip>
              <v-chip
                v-if="sem.difficultyCounts.medio > 0"
                size="x-small"
                variant="tonal"
                :color="getDifficultyColor('medio')"
                class="font-weight-bold"
              >
                {{ sem.difficultyCounts.medio }} {{ getDifficultyLabel('medio') }}
              </v-chip>
            </div>
          </div>
          <v-menu>
            <template v-slot:activator="{ props }">
              <v-btn v-bind="props" icon="mdi-dots-vertical" size="small" variant="text" class="flex-shrink-0" :aria-label="`Opções de ${semesterLabel(planStart, sem.index)}`"></v-btn>
            </template>
            <v-list density="compact">
              <v-list-item prepend-icon="mdi-calendar-search-outline" title="Verificar conflitos de horário" @click="checkSemesterSchedule(sem)"></v-list-item>
              <v-list-item prepend-icon="mdi-pencil-outline" title="Ajustar limite de créditos" @click="openLimitDialog(sem.index)"></v-list-item>
            </v-list>
          </v-menu>
        </v-card-title>
        <div v-if="postponedBySemester[sem.index]?.length" class="d-flex flex-wrap ga-1 px-3 pt-2">
          <v-chip
            v-for="p in postponedBySemester[sem.index]"
            :key="p.code"
            size="x-small"
            color="warning"
            variant="tonal"
            class="font-weight-bold"
            :title="`${p.code} adiada: ${p.reason}`"
          >
            {{ p.code }} adiada
          </v-chip>
        </div>
        <v-card-text class="pa-3">
          <div v-for="(subj, idx) in sem.subjects" :key="idx" class="subject-item d-flex align-center rounded-lg pa-2">
            <div
              class="flex-grow-1 px-1"
              :class="{ 'cursor-pointer': !subj.isPlaceholder }"
              :title="subj.isPlaceholder ? '' : 'Ver plano de ensino'"
              @click="openSyllabus(subj)"
            >
              <div class="text-body-medium font-weight-bold d-flex align-center ga-1">
                <span v-if="subj.isPlaceholder" class="text-medium-emphasis font-italic">Eletiva</span>
                <span v-else>{{ subj.code }}</span>
                <v-icon
                  v-if="violationSet.has(`${sem.index}:${subj.code}`)"
                  icon="mdi-alert-circle"
                  color="error"
                  size="16"
                  title="Pré-requisito não atendido neste semestre - mova a disciplina ou seus pré-requisitos, ou recalcule."
                ></v-icon>
                <v-icon v-if="isFrozen(subj.code, sem.index)" icon="mdi-lock" color="warning" size="16" title="Fixada: continua neste semestre ao recalcular"></v-icon>
              </div>
              <div class="text-body-small text-medium-emphasis mb-1">{{ subj.name }}</div>
              <div class="d-flex align-center flex-wrap ga-1 mb-1">
                <v-chip size="x-small" color="secondary" variant="tonal" class="font-weight-bold">{{ subj.credits }}cr</v-chip>
                <v-chip
                  v-if="!subj.isPlaceholder"
                  size="x-small"
                  :color="getDifficultyColor(getCourseDifficulty(subj.code))"
                  variant="tonal"
                  class="font-weight-bold"
                >
                  {{ getDifficultyLabel(getCourseDifficulty(subj.code)) }}
                </v-chip>
                <v-chip
                  v-if="!subj.isPlaceholder && getCourseCampus(subj.code)"
                  size="x-small"
                  color="info"
                  variant="tonal"
                  prepend-icon="mdi-map-marker-outline"
                  class="font-weight-bold"
                  :title="`Câmpus ${getCourseCampus(subj.code)}`"
                >
                  {{ getCourseCampus(subj.code) }}
                </v-chip>
              </div>
              <v-btn
                v-if="subj.isPlaceholder"
                size="small"
                density="compact"
                variant="text"
                color="primary"
                class="px-0 text-none"
                @click.stop="openPicker(sem.index, idx)"
              >
                Escolher eletiva
              </v-btn>
            </div>
            <v-menu>
              <template v-slot:activator="{ props }">
                <v-btn v-bind="props" icon="mdi-dots-vertical" size="small" variant="text" :aria-label="`Opções de ${subj.isPlaceholder ? 'eletiva a escolher' : subj.name}`"></v-btn>
              </template>
              <v-list density="compact" max-height="420">
                <v-list-item v-if="!subj.isPlaceholder" prepend-icon="mdi-book-open-outline" title="Ver plano de ensino" @click="openSyllabus(subj)"></v-list-item>
                <v-list-item
                  v-if="subj.isElective"
                  prepend-icon="mdi-swap-horizontal"
                  :title="subj.isPlaceholder ? 'Escolher eletiva' : 'Trocar eletiva'"
                  @click="openPicker(sem.index, idx)"
                ></v-list-item>
                <v-list-item
                  v-else
                  :prepend-icon="isFrozen(subj.code, sem.index) ? 'mdi-lock-open-outline' : 'mdi-lock-outline'"
                  :title="isFrozen(subj.code, sem.index) ? 'Desafixar' : 'Fixar neste semestre'"
                  @click="toggleFrozen(subj.code, sem.index)"
                ></v-list-item>
                <v-divider class="my-1"></v-divider>
                <v-list-subheader>Mover para</v-list-subheader>
                <v-list-item
                  v-for="(_, target) in semesterCards.length + 1"
                  :key="target"
                  :title="semesterLabel(planStart, target)"
                  :subtitle="target === semesterCards.length ? 'Novo semestre' : undefined"
                  :disabled="target === sem.index"
                  @click="moveCourse(sem.index, idx, target)"
                ></v-list-item>
              </v-list>
            </v-menu>
          </div>
        </v-card-text>
        <v-card-actions class="pa-3 pt-0 d-flex flex-column align-stretch ga-1">
          <v-btn
            block
            size="small"
            variant="tonal"
            color="primary"
            prepend-icon="mdi-calendar-clock-outline"
            class="text-none"
            @click="openSchedulePreview(sem)"
          >
            Gerar horário (preview)
          </v-btn>
          <v-progress-linear v-if="checkingSemIndex === sem.index" indeterminate color="primary"></v-progress-linear>
          <div v-if="scheduleChecks[sem.index]" class="text-body-small px-1" role="status">
            <div class="font-weight-bold" :class="`text-${CHECK_RESULTS[scheduleChecks[sem.index].status].color}`">
              <v-icon size="16" :icon="CHECK_RESULTS[scheduleChecks[sem.index].status].icon"></v-icon>
              {{ CHECK_RESULTS[scheduleChecks[sem.index].status].label }}
            </div>
            <div v-if="scheduleChecks[sem.index].detail" class="text-medium-emphasis">{{ scheduleChecks[sem.index].detail }}</div>
          </div>
        </v-card-actions>
      </v-card>
    </div>

    <v-card v-if="failureOptions.length" class="rounded-xl border-thin bg-surface mt-4 pa-4" elevation="1">
      <div class="d-flex align-center flex-wrap ga-4">
        <span class="text-title-medium font-weight-bold d-flex align-center ga-2">
          <v-icon icon="mdi-help-rhombus-outline" color="primary"></v-icon>
          E se eu reprovar em…
        </span>
        <v-autocomplete
          v-model="failedCode"
          :items="failureOptions"
          label="Escolha a disciplina"
          no-data-text="Nenhuma disciplina do plano com esse nome"
          density="compact"
          variant="outlined"
          clearable
          hide-details
          style="max-width: 560px; min-width: 240px"
        ></v-autocomplete>
      </div>
      <v-alert v-if="failure" :type="failure.delay ? 'warning' : 'success'" variant="tonal" class="mt-4 rounded-lg">
        <div class="font-weight-bold">
          {{ failure.delay
            ? `Atrasa a formatura em ${failure.delay} semestre(s), para o fim de ${semesterLabel(planStart, semesters.length - 1 + failure.delay)}.`
            : 'Não atrasa a formatura.' }}
        </div>
        <div v-if="failure.postponed.length" class="mt-1">
          Ficam para depois: {{ failure.postponed.map(s => s.name).join(', ') }}.
        </div>
        <div class="text-body-small mt-2">
          Estimativa: refaz os semestres seguintes sem considerar conflitos de horário nem disciplinas oferecidas só em parte do ano.
        </div>
      </v-alert>
    </v-card>

    <ElectivePickerDialog v-model="pickerOpen" :candidates="pickerCandidates" @select="selectElective" />

    <v-dialog v-model="limitDialogOpen" max-width="420">
      <v-card class="rounded-xl">
        <v-card-title class="d-flex align-center justify-space-between pa-4">
          <span class="text-title-large font-weight-bold">Ajustar limite de {{ semesterLabel(planStart, limitDialogSemIndex ?? 0) }}</span>
          <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="limitDialogOpen = false"></v-btn>
        </v-card-title>
        <v-card-text class="pa-4 pt-0">
          <v-text-field
            v-model.number="limitDialogValue"
            type="number"
            min="1"
            label="Limite de créditos para este semestre"
            variant="outlined"
            density="comfortable"
            hide-details
            autofocus
            @keyup.enter="applyLimitDialog"
          ></v-text-field>
          <div class="text-body-small text-medium-emphasis mt-2">
            Os semestres anteriores permanecem como estão; a partir deste semestre, a previsão é recalculada com o novo limite.
          </div>
        </v-card-text>
        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="limitDialogOpen = false">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" class="font-weight-bold rounded-lg" @click="applyLimitDialog">Recalcular</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <SyllabusDialog v-model="syllabusOpen" :subject="syllabusSubject" />

    <div v-if="semesterCards.length" class="mt-4 text-body-large">
      <strong>Resumo:</strong> {{ semesterCards.length }} semestre(s) restante(s), {{ planCredits.mandatory }} crédito(s) obrigatório(s) + {{ planCredits.elective }} crédito(s) eletivo(s) no total.
      <div class="text-body-small text-medium-emphasis mt-1">
        Além disso, o currículo exige {{ graduationRequirements.complementary }} créditos de atividades complementares, que não ocupam horário de aula e por isso não aparecem nos semestres acima.
      </div>
    </div>

    <v-dialog v-model="schedulePreviewOpen" max-width="1600">
      <div v-if="schedulePreviewOpen" class="schedule-preview-scroll rounded-xl bg-background pa-4">
        <GeneratedSchedule preview @back="schedulePreviewOpen = false" />
      </div>
    </v-dialog>
  </v-container>
</template>

<style scoped>
.schedule-preview-scroll {
  max-height: 90vh;
  overflow-y: auto;
}
.option-hint {
  padding-inline-start: 36px;
}
.semester-row {
  display: flex;
  gap: 16px;
  overflow-x: auto;
  padding-bottom: 8px;
}
.semester-card {
  min-width: 300px;
  flex: 0 0 300px;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.semester-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.12) !important;
}
.subject-item {
  background-color: rgba(var(--v-theme-on-surface), 0.025);
  border: 1px solid rgba(var(--v-border-color), 0.06);
  margin-bottom: 8px;
  transition: background-color 0.15s ease;
}
.subject-item:last-child {
  margin-bottom: 0;
}
.subject-item:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.05);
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
</style>

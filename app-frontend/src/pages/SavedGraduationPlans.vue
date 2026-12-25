<script setup>
import { ref, reactive, onMounted, watch } from 'vue'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { completeElectives, completionMessage, getSemesterCards, semesterLabel } from '../services/planService'
import { showSnackbar } from '../composables/useSnackbar'
import { printPlan } from '../utils/planPdf'
import { getCourseDifficulty, getDifficultyLabel, getDifficultyColor } from '../data/courseDifficulty'

const emit = defineEmits(['change-page'])

const savedPlans = ref([])
const collapsedPlans = reactive({})

const loadSavedPlans = () => {
  savedPlans.value = dataService.getSavedGraduationPlans()
}

onMounted(loadSavedPlans)
watch(() => curriculumService.selectedCourseRef.value, loadSavedPlans)

const PREFERENCE_TAG_LABELS = {
  avoidScheduleConflicts: { label: 'Sem conflito de horário', icon: 'mdi-calendar-check-outline' },
  groupByCampus: { label: 'Agrupado por câmpus', icon: 'mdi-map-marker-outline' },
  limitHardSubjects: { label: 'Dificuldade equilibrada', icon: 'mdi-scale-balance' },
  avoidRestrictedElectives: { label: 'Sem eletivas restritas', icon: 'mdi-account-lock-outline' }
}

function activeTags(plan) {
  return Object.entries(plan.preferenceTags || {}).filter(([, v]) => v).map(([k]) => PREFERENCE_TAG_LABELS[k]).filter(Boolean)
}

const updateSavedPlans = (list) => {
  savedPlans.value = list
  dataService.saveSavedGraduationPlans(list)
}

const removeSavedPlans = (remaining, message) => {
  const previous = savedPlans.value
  updateSavedPlans(remaining)
  showSnackbar(message, 'info', () => updateSavedPlans(previous))
}

const deleteSavedPlan = (id) => removeSavedPlans(savedPlans.value.filter(p => p.id !== id), 'Previsão excluída.')
const clearAllSavedPlans = () => removeSavedPlans([], 'Todas as previsões salvas foram excluídas.')

const renamingPlan = ref(null)
const newPlanName = ref('')

const startRenaming = (plan) => {
  renamingPlan.value = plan
  newPlanName.value = plan.name
}

const saveRenaming = () => {
  if (!renamingPlan.value || !newPlanName.value.trim()) return
  renamingPlan.value.name = newPlanName.value.trim()
  dataService.saveSavedGraduationPlans(savedPlans.value)
  renamingPlan.value = null
  showSnackbar('Nome da previsão atualizado!', 'success')
}

function loadPlan(plan) {
  if (curriculumService.getSelectedCourse() !== plan.courseCode) {
    curriculumService.setSelectedCourse(plan.courseCode)
  }
  dataService.saveGraduationPlan(plan.semesters)
  dataService.saveCreditLimit(plan.creditLimit)
  dataService.saveSemesterCreditLimits(plan.semesterCreditLimits || {})
  if (plan.startSemester) dataService.savePlanStart(plan.startSemester)
  dataService.saveFrozenCourses({}) // as fixadas eram do plano que estava aberto
  emit('change-page', 'graduation_plan')
}

function autoCompleteElectives(plan) {
  const { semesters, found, replaced, blockedBySchedule } = completeElectives(plan.semesters, plan.courseCode, plan.preferenceTags)
  if (found > 0) {
    plan.semesters = semesters
    dataService.saveSavedGraduationPlans(savedPlans.value)
  }
  showSnackbar(...completionMessage(found, replaced, blockedBySchedule))
}
</script>

<template>
  <v-container fluid class="pa-0">
    <v-card class="mb-6 rounded-xl border-thin shadow-premium bg-surface" elevation="1">
      <v-card-text class="pa-6 d-flex justify-space-between align-center flex-wrap ga-4">
        <div>
          <div class="d-flex align-center flex-wrap ga-3 mb-1">
            <v-icon icon="mdi-bookmark-multiple-outline" color="primary" size="x-large"></v-icon>
            <span class="text-headline-large font-weight-bold">Previsões Salvas</span>
            <v-chip color="primary" variant="tonal" class="font-weight-bold ml-2">
              {{ savedPlans.length }} previsão(ões)
            </v-chip>
          </div>
          <div class="text-body-large text-medium-emphasis">
            Acesse e gerencie suas versões salvas de previsão de formatura.
          </div>
        </div>

        <div class="d-flex flex-wrap ga-3 align-center">
          <v-btn
            v-if="savedPlans.length > 0"
            color="error"
            variant="tonal"
            prepend-icon="mdi-delete-sweep-outline"
            class="rounded-lg font-weight-bold"
            @click="clearAllSavedPlans"
          >
            Excluir Todas
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            prepend-icon="mdi-calendar-check-outline"
            class="rounded-lg font-weight-bold"
            @click="emit('change-page', 'graduation_plan')"
          >
            Ir para Previsão Atual
          </v-btn>
        </div>
      </v-card-text>
    </v-card>

    <v-card v-if="savedPlans.length === 0" class="rounded-xl pa-10 text-center border-thin bg-surface mb-6">
      <v-icon icon="mdi-bookmark-off-outline" size="64" color="medium-emphasis" class="mb-4"></v-icon>
      <div class="text-headline-small font-weight-bold mb-2">Nenhuma previsão salva ainda</div>
      <div class="text-body-large text-medium-emphasis mb-6 max-width-600 mx-auto">
        Você ainda não salvou nenhuma previsão de formatura no seu navegador. Vá até a tela de Previsão de Formatura e clique em "Salvar Previsão".
      </div>
      <v-btn
        color="primary"
        variant="elevated"
        size="large"
        prepend-icon="mdi-calendar-check-outline"
        class="rounded-lg font-weight-bold px-8"
        @click="emit('change-page', 'graduation_plan')"
      >
        Ir para Previsão de Formatura
      </v-btn>
    </v-card>

    <div v-else class="d-flex flex-column ga-6">
      <v-card
        v-for="(plan, idx) in savedPlans"
        :key="plan.id"
        variant="outlined"
        class="rounded-xl border-thin shadow-premium bg-surface"
      >
        <v-card-title class="pa-5 bg-surface-light border-bottom d-flex justify-space-between align-center flex-wrap ga-3">
          <div class="d-flex align-center ga-3">
            <v-avatar color="primary" variant="tonal" size="42" class="font-weight-bold">
              #{{ idx + 1 }}
            </v-avatar>

            <div>
              <div v-if="renamingPlan?.id === plan.id" class="d-flex align-center ga-2">
                <v-text-field
                  v-model="newPlanName"
                  density="compact"
                  variant="outlined"
                  hide-details
                  auto-select-first
                  class="font-weight-bold"
                  style="min-width: 280px;"
                  @keyup.enter="saveRenaming"
                ></v-text-field>
                <v-btn icon="mdi-check" aria-label="Salvar nome" color="success" size="small" variant="flat" @click="saveRenaming"></v-btn>
                <v-btn icon="mdi-close" aria-label="Cancelar" size="small" variant="text" @click="renamingPlan = null"></v-btn>
              </div>

              <div v-else class="d-flex align-center ga-2">
                <span class="text-title-large font-weight-bold">{{ plan.name }}</span>
                <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" title="Renomear previsão" @click="startRenaming(plan)"></v-btn>
              </div>

              <div class="text-body-small text-medium-emphasis d-flex align-center flex-wrap ga-3 mt-1">
                <span>Salva em: {{ new Date(plan.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }}</span>
                <span>•</span>
                <span class="font-weight-bold text-primary">{{ curriculumService.getCourseName(plan.courseCode) }}</span>
                <span>•</span>
                <span class="font-weight-bold text-success">{{ plan.semesters.length }} semestre(s){{ plan.startSemester ? `, até ${semesterLabel(plan.startSemester, plan.semesters.length - 1)}` : '' }}</span>
              </div>
              <div v-if="activeTags(plan).length" class="d-flex flex-wrap ga-1 mt-2">
                <v-chip
                  v-for="tag in activeTags(plan)"
                  :key="tag.label"
                  size="x-small"
                  variant="tonal"
                  color="info"
                  :prepend-icon="tag.icon"
                  class="font-weight-bold"
                >
                  {{ tag.label }}
                </v-chip>
              </div>
            </div>
          </div>

          <div class="d-flex align-center ga-2 flex-wrap">
            <v-btn
              color="primary"
              variant="flat"
              size="small"
              prepend-icon="mdi-tray-arrow-up"
              class="rounded-lg font-weight-bold"
              @click="loadPlan(plan)"
            >
              Carregar
            </v-btn>
            <v-btn
              variant="tonal"
              size="small"
              prepend-icon="mdi-file-pdf-box"
              class="rounded-lg font-weight-bold"
              @click="printPlan(plan)"
            >
              Exportar PDF
            </v-btn>
            <v-btn
              color="info"
              variant="tonal"
              size="small"
              prepend-icon="mdi-auto-fix"
              class="rounded-lg font-weight-bold"
              title="Preencher automaticamente as eletivas com cursos elegíveis"
              @click="autoCompleteElectives(plan)"
            >
              Auto completar eletivas
            </v-btn>
            <v-btn
              color="error"
              variant="tonal"
              size="small"
              prepend-icon="mdi-trash-can-outline"
              class="rounded-lg font-weight-bold"
              @click="deleteSavedPlan(plan.id)"
            >
              Excluir
            </v-btn>
            <v-btn
              :icon="collapsedPlans[plan.id] ? 'mdi-chevron-down' : 'mdi-chevron-up'"
              variant="text"
              size="small"
              :title="collapsedPlans[plan.id] ? 'Expandir previsão' : 'Recolher previsão'"
              @click="collapsedPlans[plan.id] = !collapsedPlans[plan.id]"
            ></v-btn>
          </div>
        </v-card-title>

        <v-expand-transition>
          <v-card-text v-show="!collapsedPlans[plan.id]" class="pa-3">
            <div class="semester-row">
              <v-card v-for="sem in getSemesterCards(plan.semesters, plan.courseCode)" :key="sem.index" class="semester-card rounded-xl border-thin" variant="outlined">
                <v-card-title class="pa-3 border-bottom bg-surface-light d-flex align-center ga-2">
                  <v-avatar color="primary" variant="tonal" size="30" class="font-weight-bold flex-shrink-0">
                    {{ sem.index + 1 }}
                  </v-avatar>
                  <div class="d-flex flex-column">
                    <span class="text-title-small font-weight-bold">{{ semesterLabel(plan.startSemester, sem.index) }}</span>
                    <div class="d-flex flex-wrap ga-1 mt-1">
                      <v-chip size="x-small" variant="tonal" color="primary" class="font-weight-bold">{{ sem.totalCredits }} créditos</v-chip>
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
                </v-card-title>
                <v-card-text class="pa-2">
                  <div v-for="(subj, sIdx) in sem.subjects" :key="sIdx" class="subject-item rounded-lg pa-2 mb-1">
                    <div class="text-body-medium font-weight-bold">
                      <span v-if="subj.isPlaceholder" class="text-medium-emphasis font-italic">Eletiva</span>
                      <span v-else>{{ subj.code }}</span>
                    </div>
                    <div class="text-body-small text-medium-emphasis mb-1">{{ subj.name }}</div>
                    <div class="d-flex align-center flex-wrap ga-1">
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
                    </div>
                  </div>
                </v-card-text>
              </v-card>
            </div>
          </v-card-text>
        </v-expand-transition>
      </v-card>
    </div>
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
.semester-row {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 8px;
}
.semester-card {
  min-width: 260px;
  flex: 0 0 260px;
}
.subject-item {
  background-color: rgba(var(--v-theme-on-surface), 0.025);
  border: 1px solid rgba(var(--v-border-color), 0.06);
}
</style>

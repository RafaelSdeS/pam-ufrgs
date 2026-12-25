<script setup>
import { computed, ref, reactive, watch } from 'vue'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { showSnackbar } from '../composables/useSnackbar'
import { countCourses, hasTimeConflict, replaceSection, scheduleChanges, sectionToItems, withoutSection } from '../utils/schedule'
import { printSchedule } from '../utils/schedulePdf'
import { buildShareHash } from '../utils/shareLink'
import AbsenceTracker from '../components/AbsenceTracker.vue'
import ElectiveSuggestionsModal from '../components/ElectiveSuggestionsModal.vue'
import IcsDialog from '../components/IcsDialog.vue'
import PlanBDialog from '../components/PlanBDialog.vue'
import ScheduleCalendar from '../components/ScheduleCalendar.vue'

const emit = defineEmits(['change-page'])

const savedSchedules = ref(dataService.getSavedSchedules())
const electivesModalRef = ref(null)
const icsDialogRef = ref(null)
const planBDialogRef = ref(null)

const loadSavedSchedules = () => {
  savedSchedules.value = dataService.getSavedSchedules()
}
watch(curriculumService.selectedCourseRef, loadSavedSchedules)

const collapsedSchedules = reactive({})

const updateSavedSchedules = (list) => {
  savedSchedules.value = list
  dataService.saveSavedSchedules(list)
}

const removeSavedSchedules = (remaining, message) => {
  const previous = savedSchedules.value
  updateSavedSchedules(remaining)
  showSnackbar(message, 'info', () => updateSavedSchedules(previous))
}

const deleteSavedSchedule = (id) => removeSavedSchedules(savedSchedules.value.filter(s => s.id !== id), 'Grade excluída.')
const clearAllSavedSchedules = () => removeSavedSchedules([], 'Todas as grades salvas foram excluídas.')

// Situação de cada grade diante das turmas de hoje. Só faz sentido para o semestre atual.
const statusById = computed(() => {
  const semester = dataService.getCurrentSemester()
  const turmas = dataService.getTurmas().filter(t => t.semester === semester)
  return Object.fromEntries(savedSchedules.value.map(grade => {
    const isCurrent = dataService.isFromCurrentSemester(grade)
    return [grade.id, {
      isCurrent,
      changes: isCurrent ? scheduleChanges(grade.items, turmas) : [],
      hasConflict: hasTimeConflict(grade.items)
    }]
  }))
})

const patchSchedule = (grade, patch) =>
  updateSavedSchedules(savedSchedules.value.map(g => g.id === grade.id ? { ...g, ...patch } : g))

const replaceItems = (grade, items, message) => {
  patchSchedule(grade, { items })
  showSnackbar(message, 'success', () => patchSchedule(grade, { items: grade.items }))
}

// Uma só por vez: é a grade em que o aluno está matriculado.
const toggleMine = (grade) => updateSavedSchedules(savedSchedules.value.map(g => ({ ...g, isMine: g.id === grade.id && !g.isMine })))

const canUpdate = (grade) => statusById.value[grade.id].changes.some(c => c.section)
const applyChanges = (grade) => replaceItems(
  grade,
  statusById.value[grade.id].changes.filter(c => c.section).reduce((items, { item, section }) => replaceSection(items, item, section), grade.items),
  'Grade atualizada com as turmas de hoje.'
)

const shareSchedule = async (grade) => {
  const link = window.location.href.split('#')[0] +
    buildShareHash(curriculumService.getSelectedCourse(), dataService.getCurrentSemester(), grade.items)
  try {
    await navigator.clipboard.writeText(link)
    showSnackbar('Link copiado! Quem abrir vê só as turmas e os horários desta grade.')
  } catch {
    window.prompt('Copie o link da grade:', link)
  }
}

const renamingSchedule = ref(null)
const newScheduleName = ref('')

const startRenaming = (grade) => {
  renamingSchedule.value = grade
  newScheduleName.value = grade.name
}

const saveRenaming = () => {
  if (!renamingSchedule.value || !newScheduleName.value.trim()) return
  renamingSchedule.value.name = newScheduleName.value.trim()
  dataService.saveSavedSchedules(savedSchedules.value)
  renamingSchedule.value = null
  showSnackbar('Nome da grade atualizado!', 'success')
}

const onAddElectiveSection = ({ gradeObj, section, course }) => {
  gradeObj.items.push(...sectionToItems(section, { courseName: course.name, isElective: true }))
  dataService.saveSavedSchedules(savedSchedules.value)
  showSnackbar(`Eletiva "${course.code} - ${course.name}" adicionada com sucesso à grade salva!`, 'success')
}

const removeElectiveFromSchedule = (gradeObj, item) => {
  gradeObj.items = withoutSection(gradeObj.items, item)
  dataService.saveSavedSchedules(savedSchedules.value)
  showSnackbar(`Eletiva "${item.course_code} - ${item.course_name}" removida da grade salva.`, 'success')
}
</script>

<template>
  <v-container fluid class="pa-0">
    <!-- Cabeçalho -->
    <v-card class="mb-6 rounded-xl border-thin shadow-premium bg-surface" elevation="1">
      <v-card-text class="pa-6 d-flex justify-space-between align-center flex-wrap ga-4">
        <div>
          <div class="d-flex align-center flex-wrap ga-3 mb-1">
            <v-icon icon="mdi-bookmark-check" color="primary" size="x-large"></v-icon>
            <span class="text-headline-large font-weight-bold">Grades Salvas</span>
            <v-chip color="primary" variant="tonal" class="font-weight-bold ml-2">
              {{ savedSchedules.length }} grade(s)
            </v-chip>
          </div>
          <div class="text-body-large text-medium-emphasis">
            Acesse e gerencie suas opções favoritas de grade horária para o semestre.
          </div>
        </div>

        <div class="d-flex flex-wrap ga-3 align-center">
          <v-btn
            v-if="savedSchedules.length > 0"
            color="error"
            variant="tonal"
            prepend-icon="mdi-delete-sweep-outline"
            class="rounded-lg font-weight-bold"
            @click="clearAllSavedSchedules"
          >
            Excluir Todas
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            prepend-icon="mdi-plus"
            class="rounded-lg font-weight-bold"
            @click="emit('change-page', 'generate_schedules')"
          >
            Gerar Nova Grade
          </v-btn>
        </div>
      </v-card-text>
    </v-card>

    <!-- Estado Vazio -->
    <v-card v-if="savedSchedules.length === 0" class="rounded-xl pa-10 text-center border-thin bg-surface mb-6">
      <v-icon icon="mdi-bookmark-off-outline" size="64" color="medium-emphasis" class="mb-4"></v-icon>
      <div class="text-headline-small font-weight-bold mb-2">Nenhuma grade salva ainda</div>
      <div class="text-body-large text-medium-emphasis mb-6 max-width-600 mx-auto">
        Você ainda não salvou nenhuma grade de horários no seu navegador. Vá até a tela de geração de grades, escolha sua opção preferida e clique em "Salvar grade".
      </div>
      <v-btn
        color="primary"
        variant="elevated"
        size="large"
        prepend-icon="mdi-calendar-clock"
        class="rounded-lg font-weight-bold px-8"
        @click="emit('change-page', 'generate_schedules')"
      >
        Ir para Gerar Grade
      </v-btn>
    </v-card>

    <!-- Lista de Grades Salvas -->
    <div v-else class="d-flex flex-column ga-6">
      <v-card
        v-for="(grade, idx) in savedSchedules"
        :key="grade.id"
        variant="outlined"
        class="rounded-xl border-thin shadow-premium bg-surface"
      >
        <!-- Cabeçalho do Cartão da Grade Salva -->
        <v-card-title class="pa-5 bg-surface-light border-bottom d-flex justify-space-between align-center flex-wrap ga-3">
          <div class="d-flex align-center ga-3">
            <v-avatar color="primary" variant="tonal" size="42" class="font-weight-bold">
              #{{ idx + 1 }}
            </v-avatar>

            <div>
              <!-- Se estiver renomeando este item -->
              <div v-if="renamingSchedule?.id === grade.id" class="d-flex align-center ga-2">
                <v-text-field
                  v-model="newScheduleName"
                  density="compact"
                  variant="outlined"
                  hide-details
                  auto-select-first
                  class="font-weight-bold"
                  style="min-width: 280px;"
                  @keyup.enter="saveRenaming"
                ></v-text-field>
                <v-btn icon="mdi-check" aria-label="Salvar nome" color="success" size="small" variant="flat" @click="saveRenaming"></v-btn>
                <v-btn icon="mdi-close" aria-label="Cancelar" size="small" variant="text" @click="renamingSchedule = null"></v-btn>
              </div>

              <!-- Exibição Normal do Nome -->
              <div v-else class="d-flex align-center flex-wrap ga-2">
                <span class="text-title-large font-weight-bold">{{ grade.name }}</span>
                <v-chip v-if="grade.isMine" size="small" color="primary" variant="flat" prepend-icon="mdi-star" class="font-weight-bold">Minha grade</v-chip>
                <v-chip v-if="!statusById[grade.id].isCurrent" size="small" variant="tonal" prepend-icon="mdi-archive-outline">
                  {{ grade.semester ? `Semestre ${grade.semester} encerrado` : 'De outro semestre' }}
                </v-chip>
                <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" title="Renomear grade" @click="startRenaming(grade)"></v-btn>
              </div>

              <div class="text-body-small text-medium-emphasis d-flex align-center flex-wrap ga-3 mt-1">
                <span>Salva em: {{ new Date(grade.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }}</span>
                <span>•</span>
                <span class="font-weight-bold text-primary">{{ countCourses(grade.items) }} disciplina(s)</span>
                <span>•</span>
                <span class="font-weight-bold text-success">{{ dataService.getScheduleTotalCredits(grade.items) }} créditos</span>
              </div>
            </div>
          </div>

          <!-- Ações da Grade Salva -->
          <div class="d-flex align-center ga-2 flex-wrap">
            <template v-if="statusById[grade.id].isCurrent">
              <v-btn
                color="primary"
                variant="tonal"
                size="small"
                :prepend-icon="grade.isMine ? 'mdi-star-off-outline' : 'mdi-star-outline'"
                class="rounded-lg font-weight-bold"
                title="A grade em que você se matriculou: aparece no início e conta suas faltas"
                @click="toggleMine(grade)"
              >
                {{ grade.isMine ? 'Desmarcar' : 'É a minha grade' }}
              </v-btn>
              <v-btn
                color="primary"
                variant="tonal"
                size="small"
                prepend-icon="mdi-lifebuoy"
                class="rounded-lg font-weight-bold"
                title="O que fazer se uma turma lotar"
                @click="planBDialogRef.open(grade)"
              >
                Plano B
              </v-btn>
              <v-btn
                color="primary"
                variant="tonal"
                size="small"
                prepend-icon="mdi-share-variant-outline"
                class="rounded-lg font-weight-bold"
                title="Copiar um link para esta grade"
                @click="shareSchedule(grade)"
              >
                Compartilhar
              </v-btn>
            </template>
            <v-btn
              color="warning"
              variant="flat"
              size="small"
              prepend-icon="mdi-star-plus-outline"
              class="rounded-lg font-weight-bold"
              @click="electivesModalRef.open(grade)"
            >
              Complementar com eletivas
            </v-btn>
            <v-btn
              color="primary"
              variant="flat"
              size="small"
              prepend-icon="mdi-file-pdf-box"
              class="rounded-lg font-weight-bold"
              @click="printSchedule(grade.items)"
            >
              Salvar PDF
            </v-btn>
            <v-btn
              color="primary"
              variant="tonal"
              size="small"
              prepend-icon="mdi-calendar-export-outline"
              class="rounded-lg font-weight-bold"
              @click="icsDialogRef.open(grade.items)"
            >
              Exportar .ics
            </v-btn>
            <v-btn
              color="error"
              variant="tonal"
              size="small"
              prepend-icon="mdi-trash-can-outline"
              class="rounded-lg font-weight-bold"
              @click="deleteSavedSchedule(grade.id)"
            >
              Excluir
            </v-btn>
            <v-btn
              :icon="collapsedSchedules[grade.id] ? 'mdi-chevron-down' : 'mdi-chevron-up'"
              variant="text"
              size="small"
              :title="collapsedSchedules[grade.id] ? 'Expandir grade' : 'Recolher grade'"
              @click="collapsedSchedules[grade.id] = !collapsedSchedules[grade.id]"
            ></v-btn>
          </div>
        </v-card-title>

        <v-expand-transition>
          <v-card-text v-show="!collapsedSchedules[grade.id]" class="pa-5">
            <v-alert v-if="statusById[grade.id].changes.length" type="warning" variant="tonal" class="mb-5 rounded-lg">
              <div class="font-weight-bold mb-1">As turmas mudaram desde que você salvou esta grade</div>
              <ul class="pl-5">
                <li v-for="change in statusById[grade.id].changes" :key="change.text">{{ change.text }}</li>
              </ul>
              <v-btn v-if="canUpdate(grade)" color="warning" variant="flat" size="small" prepend-icon="mdi-refresh" class="mt-3 font-weight-bold" @click="applyChanges(grade)">
                Atualizar grade
              </v-btn>
            </v-alert>
            <v-alert v-if="statusById[grade.id].hasConflict" type="error" variant="tonal" class="mb-5 rounded-lg">
              Há aulas no mesmo horário nesta grade. Veja o Plano B para trocar uma das turmas.
            </v-alert>
            <AbsenceTracker
              v-if="grade.isMine && statusById[grade.id].isCurrent"
              :items="grade.items"
              :absences="grade.absences"
              @change="patchSchedule(grade, { absences: $event })"
            />
            <ScheduleCalendar
              :items="grade.items"
              @remove-elective="removeElectiveFromSchedule(grade, $event)"
            />
          </v-card-text>
        </v-expand-transition>
      </v-card>
    </div>

    <!-- Modal de Sugestão de Eletivas -->
    <ElectiveSuggestionsModal ref="electivesModalRef" saved-grade @add-section="onAddElectiveSection" />
    <PlanBDialog ref="planBDialogRef" @replace="(grade, items) => replaceItems(grade, items, 'Turma trocada na grade.')" />
    <IcsDialog ref="icsDialogRef" />
  </v-container>
</template>

<style scoped>
.shadow-premium {
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05) !important;
}

.border-bottom {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.08) !important;
}
</style>

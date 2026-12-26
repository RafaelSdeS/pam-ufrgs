<script setup>
// Pergunta o semestre de ingresso a quem ainda não informou; depois disso, muda-se em "Trocar Curso".
import { ref } from 'vue'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { showSnackbar } from '../composables/useSnackbar'
import EntrySemesterSelect from './EntrySemesterSelect.vue'

const emit = defineEmits(['saved'])

const course = curriculumService.selectedCourseRef
const saved = ref(dataService.getEntrySemester())

function save(semester) {
  dataService.saveEntrySemester(semester)
  saved.value = semester
  const count = dataService.getWaivedCourses().length
  showSnackbar(`${count ? `Obrigatórias dispensadas: ${count}.` : 'Nenhuma obrigatória dispensada.'} Para corrigir, use "Trocar Curso".`)
  emit('saved')
}
</script>

<template>
  <v-alert v-if="!saved && Object.keys(curriculumService.getEntryWaivers(course)).length" type="info" variant="tonal" icon="mdi-calendar-question" class="mb-4 rounded-lg">
    <div class="d-flex align-center justify-space-between flex-wrap ga-3">
      <span class="prompt-text"><strong>Quando você entrou no curso?</strong> Quem entrou até 2025/2 está dispensado de algumas obrigatórias, e a previsão de formatura depende disso.</span>
      <EntrySemesterSelect :course-code="course" class="prompt-select" @update:model-value="save" />
    </div>
  </v-alert>
</template>

<style scoped>
.prompt-text { flex: 1 1 280px; }
.prompt-select { flex: 0 1 340px; min-width: 260px; }
</style>

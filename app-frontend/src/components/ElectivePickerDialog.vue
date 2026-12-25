<script setup>
import { computed, ref, watch } from 'vue'
import { dataService } from '../services/dataService'
import { matchCourse } from '../utils/searchUtils'
import { getCourseDifficulty, getDifficultyLabel, getDifficultyColor } from '../data/courseDifficulty'

const props = defineProps({ candidates: { type: Array, required: true } })
const emit = defineEmits(['select'])
const isOpen = defineModel({ type: Boolean })

const search = ref('')
const creditsFilter = ref('all')
watch(isOpen, () => {
  search.value = ''
  creditsFilter.value = 'all'
})

const offeredCodes = computed(() => new Set(dataService.getOfferedTurmas().map(t => t.course_code)))
const semester = computed(() => dataService.getCurrentSemester())

const filtered = computed(() => props.candidates.filter(c =>
  (creditsFilter.value === 'all' || c.credits === Number(creditsFilter.value)) &&
  (!search.value?.trim() || matchCourse(c, search.value))))
</script>

<template>
  <v-dialog v-model="isOpen" max-width="700" scrollable>
    <v-card class="rounded-xl">
      <v-card-title class="d-flex align-center justify-space-between pa-4">
        <span class="text-title-large font-weight-bold">Escolher Eletiva</span>
        <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="isOpen = false"></v-btn>
      </v-card-title>
      <v-card-text class="pa-4 pt-0">
        <v-text-field
          v-model="search"
          placeholder="Buscar eletiva pelo nome ou código..."
          variant="outlined"
          prepend-inner-icon="mdi-magnify"
          clearable
          density="comfortable"
          hide-details
          class="mb-3"
        ></v-text-field>
        <v-chip-group v-model="creditsFilter" mandatory class="mb-3">
          <v-chip value="all" color="primary" variant="elevated" class="font-weight-bold">Todas</v-chip>
          <v-chip value="2" color="primary" variant="tonal">2 Créditos</v-chip>
          <v-chip value="4" color="primary" variant="tonal">4 Créditos</v-chip>
          <v-chip value="6" color="primary" variant="tonal">6 Créditos</v-chip>
          <v-chip value="8" color="primary" variant="tonal">8 Créditos</v-chip>
        </v-chip-group>
        <div v-if="filtered.length === 0" class="py-8 text-center text-medium-emphasis">
          Nenhuma eletiva disponível encontrada para este semestre (pré-requisitos, créditos mínimos ou filtros).
        </div>
        <v-list v-else density="comfortable">
          <v-list-item
            v-for="c in filtered"
            :key="c.code"
            class="rounded-lg mb-1 border-thin"
            @click="emit('select', c)"
          >
            <div class="font-weight-bold text-body-medium pt-1">{{ c.code }} - {{ c.name }}</div>
            <div class="d-flex flex-wrap ga-1 my-1">
              <v-chip size="small" color="secondary" variant="tonal" class="font-weight-bold">{{ c.credits }}cr</v-chip>
              <v-chip size="small" :color="getDifficultyColor(getCourseDifficulty(c.code))" variant="tonal" class="font-weight-bold">
                {{ getDifficultyLabel(getCourseDifficulty(c.code)) }}
              </v-chip>
              <v-chip v-if="!offeredCodes.has(c.code)" size="small" variant="outlined">Sem turma em {{ semester }}</v-chip>
            </div>
          </v-list-item>
        </v-list>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.border-thin {
  border: 1px solid rgba(var(--v-border-color), 0.08) !important;
}
</style>

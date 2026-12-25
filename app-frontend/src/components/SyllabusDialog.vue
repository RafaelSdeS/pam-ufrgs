<script setup>
// Plano de ensino e turmas de uma disciplina.
import { computed, ref, watch } from 'vue'
import { dataService } from '../services/dataService'
import { formatRoom, sortItems } from '../utils/schedule'
import { parsePlano, ICON_BY_CATEGORY } from '../utils/planoParser'

const props = defineProps({ subject: { type: Object, default: null } })
const isOpen = defineModel({ type: Boolean })

const text = ref('')
const loading = ref(false)
const error = ref(false)
const sections = computed(() => parsePlano(text.value))

const turmas = computed(() => dataService.getTurmas()
  .filter(t => t.course_code === props.subject?.code)
  .map(t => ({ ...t, schedules: sortItems(t.schedules).map(s => ({ ...s, room: formatRoom(s.room) })) }))
  .sort((a, b) => a.section_code.localeCompare(b.section_code)))

watch(isOpen, async () => {
  const { subject } = props
  if (!isOpen.value) return
  text.value = ''
  error.value = false
  loading.value = true
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}planos_ensino/${encodeURIComponent(subject.code.toUpperCase())}.txt`)
    // Servidores com fallback de SPA (ex.: dev server do Vite) respondem 200 com o
    // próprio index.html para rotas inexistentes - checar o content-type evita exibir isso.
    if (!res.ok || !res.headers.get('content-type')?.includes('text/plain')) throw new Error('plano indisponível')
    const content = await res.text()
    if (props.subject === subject) text.value = content
  } catch {
    if (props.subject === subject) error.value = true
  } finally {
    if (props.subject === subject) loading.value = false
  }
})
</script>

<template>
  <v-dialog v-model="isOpen" max-width="700" scrollable>
    <v-card class="rounded-xl">
      <v-card-title class="d-flex align-center justify-space-between pa-4 border-bottom">
        <div>
          <div class="text-title-large font-weight-bold">{{ subject?.code }}</div>
          <div class="text-body-small text-medium-emphasis">{{ subject?.name }}</div>
        </div>
        <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="isOpen = false"></v-btn>
      </v-card-title>
      <v-card-text class="pa-4">
        <div v-if="turmas.length" class="mb-5">
          <div class="d-flex align-center ga-2 mb-2">
            <v-icon icon="mdi-calendar-clock-outline" color="primary" size="20"></v-icon>
            <span class="text-title-medium font-weight-bold">Turmas e Horários</span>
          </div>
          <v-divider class="mb-3"></v-divider>
          <div
            v-for="turma in turmas"
            :key="turma.section_code"
            class="mb-3"
          >
            <div class="text-body-medium">
              <strong>Turma {{ turma.section_code }}</strong>
              <span v-if="turma.professor_name"> — {{ turma.professor_name }}</span>
            </div>
            <div v-if="turma.schedules.length" class="text-body-medium text-medium-emphasis">
              <div v-for="(s, i) in turma.schedules" :key="i">
                {{ s.day_of_week }}: {{ s.start_time?.slice(0, 5) }} às {{ s.end_time?.slice(0, 5) }}{{ s.room ? ` — ${s.room}` : '' }}
              </div>
            </div>
          </div>
        </div>
        <div v-if="loading" class="d-flex justify-center py-8">
          <v-progress-circular indeterminate color="primary"></v-progress-circular>
        </div>
        <div v-else-if="error" class="text-center text-medium-emphasis py-8">
          <v-icon icon="mdi-file-document-remove-outline" size="48" class="mb-2"></v-icon>
          <div>Plano de ensino ainda não disponível para esta disciplina.</div>
        </div>
        <div v-else>
          <div
            v-for="(section, idx) in sections"
            :key="idx"
            :class="{ 'mt-5': idx > 0 }"
          >
            <div class="d-flex align-center ga-2 mb-2">
              <v-icon :icon="ICON_BY_CATEGORY[section.category] || ICON_BY_CATEGORY.generic" color="primary" size="20"></v-icon>
              <span class="text-title-medium font-weight-bold">{{ section.title }}</span>
            </div>
            <v-divider class="mb-3"></v-divider>
            <pre class="plano-text">{{ section.text }}</pre>
          </div>
        </div>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.border-bottom {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.08) !important;
}

.plano-text {
  white-space: pre-wrap;
  font-family: inherit;
  font-size: 0.875rem;
  line-height: 1.6;
  margin: 0;
}
</style>

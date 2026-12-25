<script setup>
// Contador de faltas por disciplina da "Minha grade".
import { computed } from 'vue'
import { dataService } from '../services/dataService'
import { absenceSummary } from '../utils/absences'
import { formatDuration, uniqueSections } from '../utils/schedule'

const props = defineProps({
  items: { type: Array, required: true },
  // { código da disciplina: { duração da aula em minutos: faltas } }
  absences: { type: Object, default: () => ({}) }
})
const emit = defineEmits(['change'])

const courses = computed(() => uniqueSections(props.items).map(({ course_code, course_name }) => ({
  code: course_code,
  name: course_name,
  ...absenceSummary(
    props.items.filter(i => i.course_code === course_code),
    dataService.getCourseCredits(course_code),
    props.absences[course_code]
  )
})))

const status = ({ exceeded, remaining }) => {
  if (exceeded) return { color: 'error', text: 'Passou do limite' }
  if (remaining === 0) return { color: 'error', text: 'Não pode mais faltar' }
  return { color: remaining <= 2 ? 'warning' : 'success', text: `Ainda pode faltar ${remaining} aula(s)` }
}

const setCount = (code, duration, count) =>
  emit('change', { ...props.absences, [code]: { ...props.absences[code], [duration]: Math.max(0, count) } })
</script>

<template>
  <v-card variant="outlined" class="rounded-xl border-thin pa-4 mb-5">
    <div class="d-flex align-center ga-2 mb-1">
      <v-icon icon="mdi-account-clock-outline" color="primary"></v-icon>
      <span class="text-title-medium font-weight-bold">Faltas</span>
    </div>
    <div class="text-body-small text-medium-emphasis mb-3">
      Conta 25% da carga horária (créditos × 15 horas-aula). É uma estimativa: confirme com o professor como ele registra a presença.
    </div>
    <div v-for="course in courses" :key="course.code" class="d-flex align-center flex-wrap ga-3 py-2 border-t">
      <div class="text-body-medium font-weight-medium" style="flex: 1 1 220px;">{{ course.name }}</div>
      <div v-for="{ duration, count } in course.durations" :key="duration" class="d-flex align-center ga-1">
        <v-btn
          icon="mdi-minus"
          size="x-small"
          variant="tonal"
          :aria-label="`Tirar uma falta de ${course.name}`"
          :disabled="count === 0"
          @click="setCount(course.code, duration, count - 1)"
        ></v-btn>
        <span class="text-body-medium text-center" style="min-width: 84px;">{{ count }} falta(s){{ course.durations.length > 1 ? ` de ${formatDuration(duration)}` : '' }}</span>
        <v-btn
          icon="mdi-plus"
          size="x-small"
          variant="tonal"
          :aria-label="`Somar uma falta em ${course.name}`"
          @click="setCount(course.code, duration, count + 1)"
        ></v-btn>
      </div>
      <v-chip size="small" :color="status(course).color" variant="tonal" class="font-weight-bold">{{ status(course).text }}</v-chip>
    </div>
  </v-card>
</template>

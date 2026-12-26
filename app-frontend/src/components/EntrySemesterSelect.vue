<script setup>
// Semestre de ingresso, que na CIC dispensa de algumas obrigatórias. Não aparece se o curso não tem
// dispensa por ingresso.
import { computed } from 'vue'
import { curriculumService } from '../services/curriculumService'
import { semesterLabel } from '../services/planService'

const props = defineProps({ courseCode: { type: String, required: true } })
const semester = defineModel({ type: String, default: null })

// Do limite mais antigo ao semestre seguinte ao mais novo: antes e depois disso, nada muda.
const options = computed(() => {
  const limits = Object.values(curriculumService.getEntryWaivers(props.courseCode)).sort()
  if (!limits.length) return []
  const values = [limits[0]]
  while (values.at(-1) <= limits.at(-1)) values.push(semesterLabel(limits[0], values.length))
  return values.map((value, i) => ({
    value,
    title: i === 0 ? `${value} ou antes` : i === values.length - 1 ? `${value} ou depois` : value
  })).reverse()
})
</script>

<template>
  <v-select
    v-if="options.length"
    v-model="semester"
    :items="options"
    label="Semestre de ingresso"
    variant="outlined"
    density="comfortable"
    hide-details
  ></v-select>
</template>

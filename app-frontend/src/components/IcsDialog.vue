<script setup>
// Exporta uma grade para .ics. Abra com open(items).
import { ref } from 'vue'
import { dataService } from '../services/dataService'
import { buildScheduleIcs } from '../utils/scheduleIcs'

const isOpen = ref(false)
const items = ref([])
const startDate = ref('')
const endDate = ref('')
const error = ref('')

function open(gradeItems) {
  const dates = dataService.getSemesterDates()
  items.value = gradeItems
  startDate.value = dates.start || ''
  endDate.value = dates.end || ''
  error.value = ''
  isOpen.value = true
}
defineExpose({ open })

function exportIcs() {
  if (!startDate.value || !endDate.value) {
    error.value = 'Informe as duas datas.'
    return
  }
  if (endDate.value < startDate.value) {
    error.value = 'A data de fim precisa ser depois da data de início.'
    return
  }
  const ics = buildScheduleIcs(items.value, startDate.value, endDate.value)
  if (!ics) {
    error.value = 'Nenhuma aula cai dentro do período informado.'
    return
  }
  dataService.saveSemesterDates({ start: startDate.value, end: endDate.value })

  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'horario-pam-ufrgs.ics'
  a.click()
  URL.revokeObjectURL(url)
  isOpen.value = false
}
</script>

<template>
  <v-dialog v-model="isOpen" max-width="420">
    <v-card class="rounded-xl">
      <v-card-title class="d-flex align-center justify-space-between pa-4">
        <span class="text-title-large font-weight-bold">Exportar .ics</span>
        <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="isOpen = false"></v-btn>
      </v-card-title>
      <v-card-text class="pa-4 pt-0">
        <div class="text-body-small text-medium-emphasis mb-3">
          Informe o período do semestre para as aulas se repetirem toda semana. Feriados não são descontados.
        </div>
        <v-text-field
          v-model="startDate"
          type="date"
          label="Data de início do semestre"
          variant="outlined"
          density="comfortable"
          hide-details
          class="mb-3"
        ></v-text-field>
        <v-text-field
          v-model="endDate"
          type="date"
          label="Data de fim do semestre"
          variant="outlined"
          density="comfortable"
          hide-details
        ></v-text-field>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mt-3">{{ error }}</v-alert>
      </v-card-text>
      <v-card-actions class="pa-4 pt-0">
        <v-spacer></v-spacer>
        <v-btn variant="text" @click="isOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" class="font-weight-bold rounded-lg" @click="exportIcs">Exportar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
// Plano B da matrícula: o que fazer se uma turma da grade lotar. Abra com open(grade).
import { ref } from 'vue'
import { dataService } from '../services/dataService'
import { scheduleGeneratorService } from '../services/scheduleGeneratorService'
import { campusDays, formatSectionTimes, hasInterCampusConflict, replaceSection, sectionToItems, uniqueSections } from '../utils/schedule'
import CampusChip from './CampusChip.vue'

const emit = defineEmits(['replace'])

const isOpen = ref(false)
const grade = ref(null)
const rows = ref([])

function open(gradeObj) {
  const { items } = gradeObj
  const turmas = dataService.getOfferedTurmas()
  const restrictions = dataService.getRestrictions()
  grade.value = gradeObj
  rows.value = uniqueSections(items).map(item => {
    const { swaps, rearranged } = scheduleGeneratorService.findPlanB(items, item, turmas, restrictions)
    return {
      item,
      swaps: swaps.map(section => describe(section, replaceSection(items, item, section))),
      rearranged: rearranged && describeRearranged(items, rearranged)
    }
  })
  isOpen.value = true
}
defineExpose({ open })

const campusesOf = section => campusDays(sectionToItems(section, {})).map(({ campus }) => campus)

const describe = (section, items) => ({
  section,
  items,
  times: formatSectionTimes(section),
  campuses: campusesOf(section),
  capacity: dataService.getSectionCapacity(section),
  tightCampus: hasInterCampusConflict(items)
})

function describeRearranged(items, schedule) {
  const changed = schedule
    .map(section => ({ section, old: items.find(i => i.course_code === section.course_code) }))
    .filter(({ section, old }) => section.section_code !== old.section_code)
  return {
    items: changed.reduce((list, { section, old }) => replaceSection(list, old, section), items),
    changes: changed.map(({ section, old }) => `${old.course_name}: turma ${old.section_code} → ${section.section_code} (${formatSectionTimes(section)}, câmpus ${campusesOf(section).join(' e ')})`)
  }
}

const summary = ({ swaps, rearranged }) => {
  if (swaps.length) return { color: 'success', text: `${swaps.length} alternativa(s)` }
  return rearranged ? { color: 'warning', text: 'Só mudando outras turmas' } : { color: 'error', text: 'Sem plano B' }
}

function replace(items) {
  emit('replace', grade.value, items)
  isOpen.value = false
}
</script>

<template>
  <v-dialog v-model="isOpen" max-width="760" scrollable>
    <v-card class="rounded-xl">
      <v-card-title class="d-flex align-center justify-space-between pa-4">
        <span class="text-title-large font-weight-bold">Plano B</span>
        <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="isOpen = false"></v-btn>
      </v-card-title>
      <v-card-text class="pa-4 pt-0">
        <div class="text-body-small text-medium-emphasis mb-3">
          Se uma turma lotar, veja o que cabe no lugar sem conflito de horário nem com seus bloqueios.
        </div>
        <v-expansion-panels variant="accordion">
          <v-expansion-panel v-for="row in rows" :key="row.item.course_code">
            <v-expansion-panel-title>
              <div class="d-flex align-center justify-space-between flex-wrap ga-2 w-100 pr-3">
                <span class="font-weight-bold">{{ row.item.course_name }} · Turma {{ row.item.section_code }}</span>
                <v-chip size="small" :color="summary(row).color" variant="tonal" class="font-weight-bold">{{ summary(row).text }}</v-chip>
              </div>
            </v-expansion-panel-title>
            <v-expansion-panel-text>
              <div v-for="swap in row.swaps" :key="swap.section.section_code" class="d-flex align-center justify-space-between flex-wrap ga-3 py-2 border-b">
                <div class="text-body-medium" style="flex: 1 1 260px;">
                  <div>
                    <strong>Turma {{ swap.section.section_code }}</strong> · {{ swap.section.professor_name || 'Professor a definir' }}
                    <span v-if="swap.capacity !== null" class="text-medium-emphasis">· {{ swap.capacity }} vagas</span>
                  </div>
                  <div class="d-flex align-center flex-wrap ga-2 text-medium-emphasis">
                    {{ swap.times }}
                    <CampusChip v-for="campus in swap.campuses" :key="campus" :campus="campus" />
                  </div>
                  <div v-if="swap.tightCampus" class="text-warning">Menos de 1h para trocar de câmpus.</div>
                </div>
                <v-btn color="primary" variant="tonal" size="small" prepend-icon="mdi-swap-horizontal" class="font-weight-bold" @click="replace(swap.items)">
                  Trocar
                </v-btn>
              </div>

              <div v-if="row.rearranged" class="text-body-medium">
                <p class="mb-2">Nenhuma outra turma cabe direto. Mudando também outras turmas, dá para manter todas as disciplinas:</p>
                <ul class="pl-5 mb-3">
                  <li v-for="change in row.rearranged.changes" :key="change">{{ change }}</li>
                </ul>
                <v-btn color="primary" variant="tonal" size="small" prepend-icon="mdi-swap-horizontal" class="font-weight-bold" @click="replace(row.rearranged.items)">
                  Usar esta grade
                </v-btn>
              </div>
              <p v-else-if="!row.swaps.length" class="text-body-medium mb-0">
                Não há outra combinação com todas as disciplinas. Se esta turma lotar, será preciso trocar de disciplina: garanta esta vaga primeiro.
              </p>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

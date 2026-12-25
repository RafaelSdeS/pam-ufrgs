<script setup>
// Preferências de uma disciplina escolhida: se é opcional e os professores, em ordem. Mostra também
// as turmas de cada professor, com horário e câmpus.
import { computed } from 'vue'
import { dataService } from '../services/dataService'
import { campusDays, formatSectionTimes, sectionToItems } from '../utils/schedule'
import { normalizeText } from '../utils/searchUtils'
import CampusChip from './CampusChip.vue'

const props = defineProps({
  course: { type: Object, default: null },
  sections: { type: Array, required: true } // turmas oferecidas da disciplina
})
const isOpen = defineModel({ type: Boolean })
const optional = defineModel('optional', { type: Boolean })
const professors = defineModel('professors', { type: Array, required: true }) // nomes, do preferido ao menos preferido

const MAX_PROFESSORS = 3 // a 4ª opção não vale pontos no gerador

const observation = computed(() => dataService.getCourseObservation(props.course?.code))
const rankOf = name => professors.value.findIndex(p => normalizeText(p) === normalizeText(name)) + 1

const rows = computed(() => {
  const byName = new Map()
  props.sections.forEach(section => {
    const name = section.professor_name?.trim() || ''
    byName.set(name, [...(byName.get(name) || []), {
      code: section.section_code,
      times: formatSectionTimes(section),
      campuses: campusDays(sectionToItems(section, {})),
      capacity: dataService.getSectionCapacity(section)
    }])
  })
  // Escolhido antes, mas sem turma agora: fica na lista para poder ser tirado.
  professors.value.filter(p => ![...byName.keys()].some(name => normalizeText(name) === normalizeText(p))).forEach(p => byName.set(p, []))
  // Sem professor informado, por último.
  return [...byName].map(([name, sections]) => ({ name, sections })).sort((a, b) => !a.name - !b.name || a.name.localeCompare(b.name))
})

function toggleProfessor(name) {
  professors.value = rankOf(name)
    ? professors.value.filter(p => normalizeText(p) !== normalizeText(name))
    : [...professors.value, name]
}
</script>

<template>
  <v-dialog v-model="isOpen" max-width="620" scrollable>
    <v-card v-if="course" class="rounded-xl">
      <v-card-title class="d-flex align-center justify-space-between pa-4 pb-2 ga-2">
        <span class="text-title-large font-weight-bold text-wrap">{{ course.name }}</span>
        <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="isOpen = false"></v-btn>
      </v-card-title>
      <v-card-text class="px-4 pt-0">
        <v-alert v-if="observation" type="warning" variant="tonal" density="compact" icon="mdi-information-outline" class="mb-3 text-body-small observation">{{ observation }}</v-alert>

        <v-switch v-model="optional" color="primary" label="Opcional: entra na grade só se couber" density="compact" hide-details class="mb-3"></v-switch>

        <h3 class="text-title-medium font-weight-bold my-0">Professores e turmas</h3>
        <p class="text-body-medium text-medium-emphasis mt-1 mb-3">
          Toque nos professores na ordem de sua preferência, até {{ MAX_PROFESSORS }}. As outras turmas continuam valendo.
        </p>

        <component
          :is="name ? 'button' : 'div'"
          v-for="{ name, sections: turmas } in rows"
          :key="name"
          :type="name ? 'button' : undefined"
          class="professor rounded-lg"
          :class="{ 'professor-on': rankOf(name) }"
          :aria-pressed="name ? Boolean(rankOf(name)) : undefined"
          :disabled="name && !rankOf(name) && professors.length >= MAX_PROFESSORS ? true : undefined"
          @click="name && toggleProfessor(name)"
        >
          <span class="professor-rank" aria-hidden="true">{{ rankOf(name) ? `${rankOf(name)}º` : '' }}</span>
          <span class="professor-text">
            <strong>{{ name || 'Professor a definir' }}</strong>
            <span v-if="!turmas.length" class="d-block text-body-small text-medium-emphasis">Sem turma neste semestre</span>
            <span v-for="turma in turmas" :key="turma.code" class="d-flex align-center flex-wrap ga-2 text-body-small mt-1">
              <span><strong>Turma {{ turma.code }}</strong> · {{ turma.times }}<template v-if="turma.capacity !== null"> · {{ turma.capacity }} vagas</template></span>
              <CampusChip v-for="{ campus } in turma.campuses" :key="campus" :campus="campus" size="x-small" />
            </span>
          </span>
        </component>
      </v-card-text>
      <v-card-actions class="pa-4 pt-2">
        <v-spacer></v-spacer>
        <v-btn color="primary" variant="flat" class="font-weight-bold px-6" @click="isOpen = false">Pronto</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.observation {
  white-space: pre-line;
}
.professor {
  display: flex;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  margin-bottom: 8px;
  text-align: start;
  color: inherit;
  background: none;
  border: 1px solid rgba(var(--v-border-color), 0.2);
}
button.professor:not(:disabled) {
  cursor: pointer;
}
button.professor:not(:disabled):hover {
  background-color: rgba(var(--v-theme-primary), 0.06);
}
button.professor:focus-visible {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}
button.professor:disabled {
  cursor: default;
}
.professor-on {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 1px rgb(var(--v-theme-primary));
}
.professor-rank {
  flex: 0 0 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 2px solid rgba(var(--v-border-color), 0.3);
  font-size: 0.75rem;
  font-weight: 700;
}
.professor-on .professor-rank {
  background-color: rgb(var(--v-theme-primary));
  border-color: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}
div.professor .professor-rank {
  visibility: hidden;
}
.professor-text {
  min-width: 0;
}
</style>

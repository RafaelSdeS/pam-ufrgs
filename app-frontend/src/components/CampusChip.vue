<script setup>
// Câmpus de uma aula ou turma, com a mesma cor em todas as telas. `days` mostra em que dias.
import { campusColor, UNKNOWN_CAMPUS } from '../utils/schedule'

defineProps({
  campus: { type: String, default: UNKNOWN_CAMPUS },
  days: { type: String, default: '' },
  size: { type: String, default: 'small' }
})
</script>

<template>
  <v-chip
    :size="size"
    variant="flat"
    :color="campusColor(campus)"
    :title="campus === UNKNOWN_CAMPUS ? 'O Portal não informa o câmpus desta aula. Confirme antes de se matricular.' : `Câmpus ${campus}`"
    class="campus-chip font-weight-bold"
  >
    <v-icon :icon="campus === UNKNOWN_CAMPUS ? 'mdi-map-marker-question' : 'mdi-map-marker'" start></v-icon>
    {{ campus === UNKNOWN_CAMPUS ? 'Câmpus?' : campus }}{{ days ? `: ${days}` : '' }}
  </v-chip>
</template>

<style scoped>
.campus-chip {
  flex-shrink: 0;
}
.campus-chip.v-chip--size-x-small {
  height: 18px;
  padding: 0 6px;
}
</style>

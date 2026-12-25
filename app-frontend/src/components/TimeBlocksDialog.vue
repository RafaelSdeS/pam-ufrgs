<script setup>
// Horários em que o aluno não pode ter aula. Recebe e devolve a lista de bloqueios (`hard_block`).
import { computed, reactive } from 'vue'
import { DAY_NAMES, normalizeDay } from '../utils/schedule'

const isOpen = defineModel({ type: Boolean })
const blocks = defineModel('blocks', { type: Array, required: true })

const DAYS = DAY_NAMES.slice(0, 6)
const SLOTS = [['08:30', '10:10'], ['10:30', '12:10'], ['13:30', '15:10'], ['15:30', '17:10'], ['18:30', '20:10'], ['20:30', '22:10']]

const shortTime = time => time.slice(0, 5)
const cellKey = (day, [start, end]) => `${day} ${start} ${end}`
const blockKey = block => cellKey(normalizeDay(block.day_of_week), [shortTime(block.start_time), shortTime(block.end_time)])

const CELL_KEYS = new Set(DAYS.flatMap(day => SLOTS.map(slot => cellKey(day, slot))))
const blocked = computed(() => new Set(blocks.value.map(blockKey)))
const customBlocks = computed(() => blocks.value.filter(block => !CELL_KEYS.has(blockKey(block))))

const createBlock = (day, [start, end]) => ({
  id: Date.now() + Math.random(),
  restriction_type: 'hard_block',
  day_of_week: day,
  start_time: `${start}:00`,
  end_time: `${end}:00`
})

// Um horário, a linha ou a coluna inteira: libera se já estiver tudo bloqueado.
function toggle(days, slots) {
  const cells = days.flatMap(day => slots.map(slot => ({ day, slot, key: cellKey(day, slot) })))
  const missing = cells.filter(({ key }) => !blocked.value.has(key))
  const keys = new Set(cells.map(({ key }) => key))
  blocks.value = missing.length
    ? [...blocks.value, ...missing.map(({ day, slot }) => createBlock(day, slot))]
    : blocks.value.filter(block => !keys.has(blockKey(block)))
}

const custom = reactive({ days: [], start: '', end: '' })
const isCustomValid = computed(() => custom.days.length > 0 && custom.start !== '' && custom.start < custom.end)

function addCustom() {
  if (!isCustomValid.value) return
  const added = custom.days.map(day => createBlock(day, [custom.start, custom.end])).filter(block => !blocked.value.has(blockKey(block)))
  blocks.value = [...blocks.value, ...added]
  Object.assign(custom, { days: [], start: '', end: '' })
}
</script>

<template>
  <v-dialog v-model="isOpen" max-width="620" scrollable>
    <v-card class="rounded-xl">
      <v-card-title class="d-flex align-center justify-space-between pa-4 pb-2">
        <span class="text-title-large font-weight-bold">Horários bloqueados</span>
        <v-btn icon="mdi-close" aria-label="Fechar" variant="text" @click="isOpen = false"></v-btn>
      </v-card-title>
      <v-card-text class="px-4 pt-0">
        <p class="text-body-medium text-medium-emphasis mt-0 mb-3">
          Toque nos horários em que você não pode ter aula. O nome do dia ou a hora marca a coluna ou a linha inteira.
        </p>

        <table class="blocks">
          <thead>
            <tr>
              <td></td>
              <th v-for="day in DAYS" :key="day" scope="col">
                <button type="button" class="plain-button blocks-head" :aria-label="`${day}, o dia inteiro`" @click="toggle([day], SLOTS)">{{ day.slice(0, 3) }}</button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="slot in SLOTS" :key="slot[0]">
              <th scope="row">
                <button type="button" class="plain-button blocks-head" :aria-label="`Das ${slot[0]} às ${slot[1]}, de segunda a sábado`" @click="toggle(DAYS, [slot])">{{ slot[0] }}<br>{{ slot[1] }}</button>
              </th>
              <td v-for="day in DAYS" :key="day">
                <button
                  type="button"
                  class="plain-button blocks-cell"
                  :class="{ 'blocks-cell-on': blocked.has(cellKey(day, slot)) }"
                  :aria-pressed="blocked.has(cellKey(day, slot))"
                  :aria-label="`${day}, das ${slot[0]} às ${slot[1]}`"
                  @click="toggle([day], [slot])"
                >
                  <v-icon v-if="blocked.has(cellKey(day, slot))" icon="mdi-cancel" size="18"></v-icon>
                </button>
              </td>
            </tr>
          </tbody>
        </table>

        <h3 class="text-title-small font-weight-bold mt-5 mb-2">Outro horário</h3>
        <v-form class="custom-block" @submit.prevent="addCustom">
          <v-select v-model="custom.days" :items="DAYS" label="Dias" multiple variant="outlined" density="compact" hide-details class="custom-days"></v-select>
          <v-text-field v-model="custom.start" label="Início" type="time" variant="outlined" density="compact" hide-details></v-text-field>
          <v-text-field v-model="custom.end" label="Fim" type="time" variant="outlined" density="compact" hide-details></v-text-field>
          <v-btn type="submit" color="primary" variant="tonal" height="40" class="font-weight-bold" :disabled="!isCustomValid">Bloquear</v-btn>
        </v-form>
        <div v-if="customBlocks.length" class="d-flex flex-wrap ga-2 mt-3">
          <v-chip
            v-for="block in customBlocks"
            :key="block.id"
            color="error"
            variant="tonal"
            closable
            close-label="Liberar horário"
            @click:close="blocks = blocks.filter(b => b !== block)"
          >
            {{ normalizeDay(block.day_of_week).replace('-feira', '') }}, {{ shortTime(block.start_time) }} às {{ shortTime(block.end_time) }}
          </v-chip>
        </div>
      </v-card-text>
      <v-card-actions class="pa-4 pt-2">
        <v-btn v-if="blocks.length" color="error" variant="text" class="font-weight-bold" @click="blocks = []">Liberar todos</v-btn>
        <v-spacer></v-spacer>
        <v-btn color="primary" variant="flat" class="font-weight-bold px-6" @click="isOpen = false">Pronto</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.blocks {
  width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 4px;
}
.blocks th,
.blocks td {
  padding: 0;
}
.blocks-head {
  width: 100%;
  min-height: 32px;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 1.25;
}
.blocks-head:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.08);
}
.blocks-cell {
  display: block;
  width: 100%;
  height: 40px;
  border-radius: 6px;
  background-color: rgba(var(--v-theme-on-surface), 0.06);
}
.blocks-cell:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.14);
}
.blocks-cell-on,
.blocks-cell-on:hover {
  background-color: rgb(var(--v-theme-error));
  color: rgb(var(--v-theme-on-error));
}
.blocks button:focus-visible {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}
.custom-block {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: 8px;
}
@media (max-width: 599px) {
  .custom-block {
    grid-template-columns: 1fr 1fr;
  }
  .custom-days,
  .custom-block .v-btn {
    grid-column: 1 / -1;
  }
}
</style>

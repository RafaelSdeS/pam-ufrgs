<script setup>
// Calendário semanal de uma grade, em tabela ou dia a dia. Usado nas grades geradas, nas salvas
// e na comparação lado a lado.
import { computed } from 'vue'
import { useDisplay } from 'vuetify'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { campusDays, courseColors, formatPlace, formatRoom, hasCampusWarning, layoutSchedule, sectionKey, timeToMinutes } from '../utils/schedule'
import CampusChip from './CampusChip.vue'

const props = defineProps({
  items: { type: Array, required: true },
  // Mapa { código da disciplina: turma } das turmas fixadas. Sem ele, não há opção de fixar.
  fixedSections: { type: Object, default: null },
  // courseColors de várias grades juntas, para a disciplina ter a mesma cor em todas.
  colors: { type: Object, default: null },
  // Só a tabela, sem detalhes nem ações.
  compact: Boolean,
  // Sem o botão de remover eletiva.
  readonly: Boolean
})
const emit = defineEmits(['remove-elective', 'toggle-pin'])

// Sem v-model no pai, cada calendário guarda o próprio modo ('grid' ou 'timeline') e o próprio dia.
const viewMode = defineModel('viewMode', { type: String })
const selectedDay = defineModel('day', { type: Number, default: 1 })

const HOUR_HEIGHT = 72

const { mobile } = useDisplay()
const mode = computed(() => props.compact ? 'grid' : viewMode.value || (mobile.value ? 'timeline' : 'grid'))

const cardColors = computed(() => props.colors || courseColors(props.items))
const layout = computed(() => layoutSchedule(props.items))
const hours = computed(() => {
  const { startHour, endHour } = layout.value
  return Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i)
})

const days = computed(() => layout.value.days.map(day => ({
  ...day,
  campuses: campusDays(day.items).map(({ campus }) => campus),
  cards: day.items.map(item => {
    const start = timeToMinutes(item.start_time)
    const duration = Math.max(0, timeToMinutes(item.end_time) - start)
    return {
      item,
      key: `${sectionKey(item)}-${item.start_time}`,
      color: cardColors.value[item.course_code],
      room: formatRoom(item.room),
      time: `${item.start_time.slice(0, 5)} às ${item.end_time.slice(0, 5)}`,
      capacity: dataService.getSectionCapacity(item),
      observation: dataService.getItemObservation(item),
      isElective: curriculumService.isElectiveItem(item),
      campusWarning: hasCampusWarning(props.items, item),
      style: {
        top: `${(start / 60 - layout.value.startHour) * HOUR_HEIGHT}px`,
        height: `${duration / 60 * HOUR_HEIGHT - 6}px` // folga entre aulas seguidas
      }
    }
  })
})))
// "seg, qua" ou, com um câmpus só, "todas as aulas".
const campusSummary = computed(() => campusDays(props.items).map(({ campus, days }, _, all) => ({
  campus,
  days: all.length === 1 ? 'todas as aulas' : days.map(day => day.slice(0, 3).toLowerCase()).join(', ')
})))
const activeDay = computed(() => days.value.find(day => day.index === selectedDay.value) || days.value[0])

const isPinned = (item) => props.fixedSections?.[item.course_code] === item.section_code
const pinLabel = (item) => isPinned(item) ? `Desafixar Turma ${item.section_code}` : `Fixar esta turma (${item.section_code})`
</script>

<template>
  <div>
    <!-- Alternador de modo -->
    <div v-if="!compact" class="d-flex align-center justify-space-between flex-wrap ga-2 mb-4">
      <div class="d-flex align-center flex-wrap ga-2">
        <CampusChip v-for="{ campus, days: campusDaysText } in campusSummary" :key="campus" :campus="campus" :days="campusDaysText" />
      </div>
      <v-btn-group variant="outlined" density="compact" color="primary" class="rounded-lg">
        <v-btn
          :variant="mode === 'grid' ? 'flat' : 'outlined'"
          prepend-icon="mdi-grid"
          class="text-none font-weight-bold text-body-small"
          @click="viewMode = 'grid'"
        >
          Semana
        </v-btn>
        <v-btn
          :variant="mode === 'timeline' ? 'flat' : 'outlined'"
          prepend-icon="mdi-view-day-outline"
          class="text-none font-weight-bold text-body-small"
          @click="viewMode = 'timeline'"
        >
          Dia a dia
        </v-btn>
      </v-btn-group>
    </div>

    <!-- Dia a dia -->
    <div v-if="mode === 'timeline'">
      <v-tabs
        :model-value="activeDay.index"
        color="primary"
        density="compact"
        show-arrows
        class="mb-4 border-b"
        @update:model-value="selectedDay = $event"
      >
        <v-tab v-for="day in days" :key="day.index" :value="day.index" class="font-weight-bold text-none">
          {{ day.name }}
          <v-chip size="x-small" :color="day.cards.length ? 'primary' : 'medium-emphasis'" class="ml-1 font-weight-bold">
            {{ day.cards.length }}
          </v-chip>
        </v-tab>
      </v-tabs>

      <div v-if="activeDay.cards.length > 0" class="d-flex flex-column ga-3">
        <v-card
          v-for="{ item, ...card } in activeDay.cards"
          :key="card.key"
          variant="outlined"
          :color="card.color"
          class="pa-4 rounded-xl d-flex flex-column ga-2"
        >
          <div class="d-flex justify-space-between align-center flex-wrap ga-2">
            <div class="d-flex align-center ga-2">
              <span v-if="card.campusWarning" title="Câmpus não informado em aula próxima a outra">⚠️</span>
              <span class="font-weight-bold text-title-medium">{{ item.course_code }} - {{ item.course_name }}</span>
            </div>
            <div class="d-flex align-center ga-1">
              <v-chip size="small" :color="card.color" variant="flat" class="font-weight-bold">{{ card.time }}</v-chip>
              <CampusChip :campus="item.campus" />
              <v-btn
                v-if="card.isElective && !readonly"
                icon="mdi-close"
                size="x-small"
                variant="text"
                color="error"
                title="Remover eletiva desta grade"
                @click="emit('remove-elective', item)"
              ></v-btn>
            </div>
          </div>

          <div class="d-flex align-center ga-4 text-body-medium flex-wrap">
            <span class="d-flex align-center"><strong>Turma:</strong>&nbsp;{{ item.section_code }}</span>
            <span v-if="card.capacity !== null" class="d-inline-flex align-center text-body-small opacity-90">
              <v-icon icon="mdi-account-group" size="x-small" class="mr-1"></v-icon>{{ card.capacity }} vagas
            </span>
            <span class="d-flex align-center"><v-icon size="16" class="mr-1">mdi-account</v-icon> {{ item.professor_name || 'A definir' }}</span>
            <span class="d-flex align-center"><v-icon size="16" class="mr-1">mdi-door</v-icon> {{ card.room || 'Sala a definir' }}</span>
            <span v-if="card.observation" class="d-flex align-center text-warning font-weight-medium w-100" style="white-space: pre-line;">
              <v-icon size="16" color="warning" class="mr-1 mt-1">mdi-information-outline</v-icon>
              <span><strong>Observações:</strong><br>{{ card.observation }}</span>
            </span>
          </div>

          <template v-if="fixedSections">
            <v-divider class="my-1"></v-divider>
            <div>
              <v-btn
                :color="isPinned(item) ? 'error' : 'primary'"
                variant="tonal"
                size="small"
                class="text-none font-weight-bold rounded-lg"
                :prepend-icon="isPinned(item) ? 'mdi-pin-off' : 'mdi-pin'"
                @click="emit('toggle-pin', item)"
              >
                {{ pinLabel(item) }}
              </v-btn>
            </div>
          </template>
        </v-card>
      </div>
      <div v-else class="text-center pa-8 border rounded-xl bg-surface-light text-medium-emphasis">
        <v-icon icon="mdi-calendar-check-outline" size="40" class="mb-2"></v-icon>
        <div class="font-weight-bold text-body-large">Nenhuma aula programada para este dia!</div>
        <div class="text-body-small">Seu dia está livre nesta grade.</div>
      </div>
    </div>

    <!-- Tabela semanal -->
    <div v-else class="calendar-wrapper rounded-xl bg-surface">
      <div class="calendar-container" :class="{ 'calendar-compact': compact }">
        <div class="calendar-header">
          <div class="time-axis-header"></div>
          <div v-for="day in days" :key="day.index" class="day-header-col">
            {{ day.name.replace('-feira', '') }}
            <div class="day-campuses">
              <template v-for="(campus, i) in day.campuses" :key="campus">
                <v-icon v-if="i > 0" icon="mdi-arrow-right" size="12"></v-icon>
                <CampusChip :campus="campus" size="x-small" />
              </template>
            </div>
          </div>
        </div>

        <div class="calendar-body">
          <div class="time-axis">
            <div v-for="hour in hours" :key="hour" class="time-label-container" :style="{ height: `${HOUR_HEIGHT}px` }">
              <span class="time-label">{{ String(hour).padStart(2, '0') }}:00</span>
            </div>
          </div>

          <div class="grid-area">
            <div class="grid-lines-bg">
              <div v-for="hour in hours" :key="hour" class="grid-hour-row" :style="{ height: `${HOUR_HEIGHT}px` }"></div>
            </div>

            <div class="columns-container" :style="{ height: `${hours.length * HOUR_HEIGHT}px` }">
              <div v-for="day in days" :key="day.index" class="day-column">
                <v-card
                  v-for="{ item, ...card } in day.cards"
                  :key="card.key"
                  variant="tonal"
                  :color="card.color"
                  class="class-card pa-2 rounded-lg text-left"
                  :class="{ 'elective-card-hatched': card.isElective, 'cursor-pointer': fixedSections }"
                  elevation="0"
                  :style="card.style"
                >
                  <v-btn
                    v-if="card.isElective && !compact && !readonly"
                    icon="mdi-close"
                    size="x-small"
                    variant="flat"
                    color="error"
                    class="elective-remove-btn"
                    title="Remover eletiva desta grade"
                    @click.stop="emit('remove-elective', item)"
                  ></v-btn>
                  <div class="text-body-small font-weight-bold d-flex align-center justify-space-between ga-1">
                    <span class="card-title-clamp">
                      <span v-if="card.campusWarning" title="Câmpus não informado em aula próxima a outra">⚠️</span>
                      <v-icon v-if="card.observation" size="12" color="warning">mdi-information-outline</v-icon>
                      {{ item.course_name }}
                    </span>
                    <v-icon v-if="isPinned(item)" icon="mdi-pin" size="x-small" color="primary" title="Turma Fixada"></v-icon>
                  </div>
                  <div class="text-body-small card-text-clamp d-flex align-center justify-space-between">
                    <CampusChip :campus="item.campus" size="x-small" />
                    <span v-if="card.capacity !== null && !compact" class="d-inline-flex align-center ml-1 text-body-small opacity-90" :title="`Vagas oferecidas para veteranos: ${card.capacity}`">
                      <v-icon icon="mdi-account-group" size="x-small" class="mr-1"></v-icon>{{ card.capacity }}
                    </span>
                  </div>
                  <div class="text-body-small card-text-clamp">{{ card.room || 'Sala a definir' }}</div>
                  <div class="text-body-small card-text-clamp"><strong>Turma:</strong> {{ item.section_code }}</div>
                  <div v-if="item.professor_name" class="text-body-small card-text-clamp">
                    <strong>Prof:</strong> {{ item.professor_name }}
                  </div>

                  <!-- Detalhes ao passar o mouse -->
                  <v-tooltip
                    v-if="!compact"
                    activator="parent"
                    location="top"
                    open-delay="200"
                    max-width="360"
                  >
                    <div class="pa-2">
                      <div class="text-title-small font-weight-bold border-b pb-1 mb-1">{{ item.course_name }}</div>
                      <div class="text-body-small mb-1"><strong>Código da Cadeira:</strong> {{ item.course_code }}</div>
                      <div class="text-body-small mb-1 d-flex align-center justify-space-between">
                        <span><strong>Turma:</strong> {{ item.section_code }}</span>
                        <span v-if="card.capacity !== null" class="d-inline-flex align-center ml-1 opacity-90">
                          <v-icon icon="mdi-account-group" size="x-small" class="mr-1"></v-icon>{{ card.capacity }} vagas (veteranos)
                        </span>
                      </div>
                      <div class="text-body-small mb-1"><strong>Local:</strong> {{ formatPlace(item) }}</div>
                      <div v-if="item.professor_name" class="text-body-small mb-1"><strong>Professor:</strong> {{ item.professor_name }}</div>
                      <div v-if="card.observation" class="text-body-small mt-2 pt-1 border-t text-warning font-weight-medium" style="white-space: pre-line;">
                        <strong>Observações:</strong><br>{{ card.observation }}
                      </div>
                      <div v-if="card.campusWarning" class="pa-2 mt-2 rounded border text-body-small">
                        ⚠️ <strong>Câmpus não informado:</strong> o Portal não diz onde é esta aula, e há outra no mesmo dia com menos de 1h de intervalo. Confira se dá tempo de se deslocar.
                      </div>
                      <div v-if="fixedSections" class="mt-2 pt-1 border-t text-body-small">
                        💡 <em>Clique nesta disciplina para ver opções de fixar/desafixar turma</em>
                      </div>
                    </div>
                  </v-tooltip>

                  <!-- Fixar turma ao clicar -->
                  <v-menu v-if="fixedSections" activator="parent" location="top" :close-on-content-click="false" max-width="340">
                    <v-card class="pa-4 rounded-xl elevation-6">
                      <div class="d-flex align-center justify-space-between mb-2">
                        <span class="text-title-small font-weight-bold">{{ item.course_name }}</span>
                        <CampusChip :campus="item.campus" />
                      </div>
                      <div class="text-body-small mb-1 d-flex align-center justify-space-between">
                        <span><strong>Código:</strong> {{ item.course_code }} | <strong>Turma:</strong> {{ item.section_code }}</span>
                        <span v-if="card.capacity !== null" class="d-inline-flex align-center ml-2 opacity-90" :title="`Vagas oferecidas para veteranos: ${card.capacity}`">
                          <v-icon icon="mdi-account-group" size="x-small" class="mr-1"></v-icon>{{ card.capacity }}
                        </span>
                      </div>
                      <div v-if="item.professor_name" class="text-body-small mb-2 text-medium-emphasis">
                        <strong>Professor:</strong> {{ item.professor_name }}
                      </div>
                      <v-divider class="my-2"></v-divider>
                      <v-btn
                        :color="isPinned(item) ? 'error' : 'primary'"
                        variant="flat"
                        size="small"
                        block
                        class="text-none font-weight-bold rounded-lg mt-2"
                        :prepend-icon="isPinned(item) ? 'mdi-pin-off' : 'mdi-pin'"
                        @click="emit('toggle-pin', item)"
                      >
                        {{ pinLabel(item) }}
                      </v-btn>
                    </v-card>
                  </v-menu>
                </v-card>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.calendar-wrapper {
  overflow-x: auto;
  border: 1px solid rgba(var(--v-border-color), 0.08);
}

.calendar-container {
  min-width: 620px;
  display: flex;
  flex-direction: column;
}

.calendar-compact {
  min-width: 540px;
}

/* Cabeçalho */
.calendar-header {
  display: flex;
  background-color: rgba(var(--v-theme-on-surface), 0.03);
  border-bottom: 1px solid rgba(var(--v-border-color), 0.08);
  font-weight: bold;
}

.time-axis-header {
  width: 56px;
  flex-shrink: 0;
  border-right: 1px solid rgba(var(--v-border-color), 0.08);
}

.day-header-col {
  flex: 1;
  text-align: center;
  padding: 10px 4px;
  color: rgb(var(--v-theme-on-surface));
  border-right: 1px solid rgba(var(--v-border-color), 0.08);
}

.day-campuses {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 2px;
  min-height: 18px;
  margin-top: 4px;
}

.day-header-col:last-child {
  border-right: none;
}

/* Corpo */
.calendar-body {
  display: flex;
  position: relative;
}

/* Eixo de Tempo */
.time-axis {
  width: 56px;
  flex-shrink: 0;
  border-right: 1px solid rgba(var(--v-border-color), 0.08);
  background-color: rgba(var(--v-theme-on-surface), 0.01);
  user-select: none;
}

.time-label-container {
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 4px;
}

.time-label {
  font-size: 0.75rem;
  font-weight: bold;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* Área de Grade */
.grid-area {
  flex-grow: 1;
  position: relative;
}

.grid-lines-bg {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
}

.grid-hour-row {
  border-bottom: 1px dashed rgba(var(--v-border-color), 0.08);
  box-sizing: border-box;
}

.grid-hour-row:last-child {
  border-bottom: none;
}

/* Colunas dos Dias */
.columns-container {
  display: flex;
  position: relative;
  width: 100%;
  z-index: 1;
}

.day-column {
  flex: 1;
  position: relative;
  height: 100%;
  border-right: 1px solid rgba(var(--v-border-color), 0.08);
  box-sizing: border-box;
}

.day-column:last-child {
  border-right: none;
}

/* Cartão da Aula */
.class-card {
  position: absolute;
  left: 4px;
  right: 4px;
  z-index: 10;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
  overflow: hidden;
  box-sizing: border-box;
  border-inline-start: 4px solid currentColor;
}

.class-card:hover {
  transform: scale(1.02);
  z-index: 20 !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15) !important;
}

.elective-card-hatched::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-image: repeating-linear-gradient(
    -45deg,
    currentColor,
    currentColor 2px,
    transparent 2px,
    transparent 8px
  );
  opacity: 0.15;
  pointer-events: none;
  z-index: 1;
  border-radius: inherit;
}

.elective-card-hatched {
  border: 1.5px dashed currentColor !important;
}

.elective-remove-btn {
  position: absolute;
  top: 2px;
  right: 2px;
  z-index: 5;
  opacity: 0.85;
}

.card-title-clamp {
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.2;
}

.card-text-clamp {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  margin-top: 2px;
}
</style>

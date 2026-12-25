<script setup>
// Miniatura de uma grade: a semana em blocos coloridos, para comparar opções de relance.
import { computed } from 'vue'
import { dayIndex, sectionKey, timeToMinutes } from '../utils/schedule'

const props = defineProps({
  items: { type: Array, required: true },
  colors: { type: Object, required: true }, // courseColors
  // layoutSchedule de todas as opções juntas, para as miniaturas terem os mesmos dias e horários.
  scale: { type: Object, required: true },
  dayNames: Boolean
})

const days = computed(() => {
  const { startHour, endHour } = props.scale
  const percent = minutes => `${minutes / ((endHour - startHour) * 60) * 100}%`
  return props.scale.days.map(day => props.items
    .filter(item => dayIndex(item.day_of_week) === day.index)
    .map(item => {
      const start = timeToMinutes(item.start_time)
      return {
        key: `${sectionKey(item)}-${item.start_time}`,
        style: {
          top: percent(start - startHour * 60),
          height: percent(timeToMinutes(item.end_time) - start),
          backgroundColor: `rgb(var(--v-theme-${props.colors[item.course_code]}))`
        }
      }
    }))
})
</script>

<template>
  <div v-if="dayNames" class="thumb-names text-body-small text-medium-emphasis" aria-hidden="true">
    <span v-for="day in scale.days" :key="day.index">{{ day.name.slice(0, 3) }}</span>
  </div>
  <div class="thumb" aria-hidden="true">
    <div v-for="(blocks, i) in days" :key="i" class="thumb-day">
      <span v-for="block in blocks" :key="block.key" class="thumb-block" :style="block.style"></span>
    </div>
  </div>
</template>

<style scoped>
.thumb {
  display: flex;
  gap: 3px;
  height: 84px;
}
.thumb-names {
  display: flex;
  gap: 3px;
  text-align: center;
}
.thumb-names span {
  flex: 1;
}
.thumb-day {
  flex: 1;
  position: relative;
  border-radius: 3px;
  background-color: rgba(var(--v-theme-on-surface), 0.05);
}
.thumb-block {
  position: absolute;
  left: 0;
  right: 0;
  border-radius: 3px;
}
</style>

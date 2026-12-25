<script setup>
// Grade recebida por link (utils/shareLink.js). Mostra e deixa salvar; não mexe em mais nada de quem abre.
import { computed, ref, watch } from 'vue'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { showSnackbar } from '../composables/useSnackbar'
import { sectionKey, sectionToItems } from '../utils/schedule'
import { parseShareHash } from '../utils/shareLink'
import ScheduleCalendar from '../components/ScheduleCalendar.vue'

const props = defineProps({ link: { type: String, default: '' } })
const emit = defineEmits(['change-page'])

const shared = computed(() => {
  const parsed = parseShareHash(props.link)
  if (!parsed) return null
  const { courseCode, semester, sections } = parsed
  const turmas = new Map(dataService.getTurmas(courseCode).filter(t => t.semester === semester).map(t => [sectionKey(t), t]))
  const mandatory = new Set(curriculumService.getCurriculumSubjects(courseCode).map(s => s.code))
  const nameOf = code => dataService.getCourseByCode(code, courseCode)?.name
  const items = sections.filter(s => turmas.has(sectionKey(s))).flatMap(s => sectionToItems(turmas.get(sectionKey(s)), {
    courseName: nameOf(s.course_code),
    isElective: !mandatory.has(s.course_code)
  }))
  return {
    courseCode,
    semester,
    items,
    credits: [...new Set(items.map(i => i.course_code))].reduce((sum, code) => sum + dataService.getCourseCredits(code, courseCode), 0),
    missing: sections.filter(s => !turmas.has(sectionKey(s))).map(s => `${nameOf(s.course_code) || s.course_code} (turma ${s.section_code})`)
  }
})

const isSaved = ref(false)
watch(() => props.link, () => { isSaved.value = false })

function save() {
  const { courseCode, semester, items } = shared.value
  dataService.saveSavedSchedules([...dataService.getSavedSchedules(courseCode), {
    id: Date.now() + Math.random(),
    name: 'Grade compartilhada',
    createdAt: new Date().toISOString(),
    semester,
    items
  }], courseCode)
  isSaved.value = true
  const isOtherCourse = courseCode !== curriculumService.getSelectedCourse()
  showSnackbar(`Grade salva em "Grades Salvas"${isOtherCourse ? ` de ${curriculumService.getCourseName(courseCode)}` : ''}.`)
}
</script>

<template>
  <v-container class="pa-0">
    <v-card class="rounded-xl border-thin bg-surface" elevation="1">
      <v-card-text class="pa-4 pa-md-6">
        <div class="d-flex align-center ga-3 mb-2">
          <v-icon icon="mdi-share-variant-outline" color="primary" size="x-large"></v-icon>
          <h1 class="text-headline-large font-weight-bold">Grade compartilhada</h1>
        </div>

        <template v-if="shared?.items.length">
          <div class="d-flex flex-wrap ga-2 mb-4">
            <v-chip color="primary" variant="tonal" class="font-weight-bold">{{ curriculumService.getCourseName(shared.courseCode) }}</v-chip>
            <v-chip color="primary" variant="tonal" class="font-weight-bold">{{ shared.semester }}</v-chip>
            <v-chip color="success" variant="tonal" class="font-weight-bold">{{ shared.credits }} créditos</v-chip>
          </div>
          <v-alert v-if="shared.missing.length" type="warning" variant="tonal" class="mb-4 rounded-lg">
            Não encontrei estas turmas do link: {{ shared.missing.join(', ') }}.
          </v-alert>
          <ScheduleCalendar :items="shared.items" readonly />
          <div class="d-flex flex-wrap ga-3 mt-6">
            <v-btn color="success" variant="flat" class="rounded-lg font-weight-bold" prepend-icon="mdi-bookmark-plus-outline" :disabled="isSaved" @click="save">
              {{ isSaved ? 'Grade salva' : 'Salvar nas minhas grades' }}
            </v-btn>
            <v-btn color="primary" variant="tonal" class="rounded-lg font-weight-bold" prepend-icon="mdi-calendar-clock" @click="emit('change-page', 'generate_schedules')">
              Montar a minha grade
            </v-btn>
          </div>
        </template>

        <template v-else>
          <v-alert type="warning" variant="tonal" class="my-4 rounded-lg">
            {{ shared
              ? `As turmas deste link, de ${shared.semester}, não estão no app. O link pode ser de um semestre que já passou.`
              : 'Este link de grade está incompleto ou não é válido. Peça para quem enviou copiar o link de novo.' }}
          </v-alert>
          <v-btn color="primary" variant="flat" class="rounded-lg font-weight-bold" prepend-icon="mdi-home-outline" @click="emit('change-page', 'home')">
            Ir para o início
          </v-btn>
        </template>
      </v-card-text>
    </v-card>
  </v-container>
</template>

<script setup>
import { computed, ref } from 'vue'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { isPlanStale, semesterLabel } from '../services/planService'
import { DAY_NAMES, dayIndex, formatRoom, sortItems } from '../utils/schedule'
import BetaNotice from '../components/BetaNotice.vue'
import CampusChip from '../components/CampusChip.vue'
import EntrySemesterPrompt from '../components/EntrySemesterPrompt.vue'

const emit = defineEmits(['change-page'])

// O localStorage não é reativo: muda quando o aluno informa o semestre de ingresso.
const entryAnswers = ref(0)

const summary = computed(() => {
  entryAnswers.value
  const course = curriculumService.selectedCourseRef.value
  const semester = dataService.getCurrentSemester()
  const done = dataService.getCompletedCreditsByType(course)
  const plan = dataService.getGraduationPlan()
  const isStale = isPlanStale(plan, course)
  const mySchedule = dataService.getMySchedule()

  const now = new Date()
  const today = now.getDay() || 7 // domingo é 0 no Date e 7 no dayIndex
  const date = now.toLocaleDateString('sv-SE') // AAAA-MM-DD, no fuso do aluno
  const { start, end } = dataService.getSemesterDates()

  return {
    semester,
    credits: [
      { label: 'Obrigatórios', done: done.mandatory, required: dataService.getStudentSubjects(course).reduce((sum, s) => sum + s.credits, 0) },
      { label: 'Eletivos', done: done.elective, required: curriculumService.getGraduationRequirements(course).elective }
    ],
    graduation: plan.length && !isStale ? semesterLabel(dataService.getPlanStart(), plan.length - 1) : null,
    mySchedule,
    dayName: DAY_NAMES[today - 1],
    isBreak: Boolean((start && date < start) || (end && date > end)),
    classes: sortItems((mySchedule?.items || []).filter(item => dayIndex(item.day_of_week) === today)),
    nextStep: getNextStep({ semester, plan, isStale, mySchedule })
  }
})

function getNextStep({ semester, plan, isStale, mySchedule }) {
  if (dataService.getCompletedCourses().length === 0) {
    return { text: 'Carregue seu histórico para o app saber o que você já concluiu.', button: 'Carregar histórico', page: 'curriculum' }
  }
  if (!dataService.getSavedSchedules().some(grade => dataService.isFromCurrentSemester(grade))) {
    return { text: `Monte e salve sua grade de ${semester}.`, button: 'Gerar grade', page: 'generate_schedules' }
  }
  if (!mySchedule) {
    return { text: 'Marque a grade em que você se matriculou, para ver aqui as aulas do dia e contar suas faltas.', button: 'Ver grades salvas', page: 'saved_schedules' }
  }
  if (!plan.length) return { text: 'Veja em que semestre você deve se formar.', button: 'Ver previsão', page: 'graduation_plan' }
  if (isStale) return { text: 'Suas disciplinas cursadas ou dispensadas, ou as eletivas do curso, mudaram desde a última previsão de formatura.', button: 'Atualizar previsão', page: 'graduation_plan' }
  return null
}
</script>

<template>
  <div>
    <h1 class="text-headline-large font-weight-bold text-primary mb-4">
      Página Auxiliar à Matrícula na UFRGS
    </h1>

    <v-divider class="mb-6"></v-divider>

    <BetaNotice :course-code="curriculumService.getSelectedCourse()" class="mb-4" />
    <EntrySemesterPrompt @saved="entryAnswers++" />

    <v-card class="pa-4 pa-md-6 mb-6" elevation="2" rounded="lg">
      <v-row>
        <v-col cols="12" md="6">
          <h2 class="text-title-large font-weight-bold mb-3">Seu progresso</h2>
          <div v-for="{ label, done, required } in summary.credits" :key="label" class="mb-4">
            <div class="d-flex justify-space-between text-body-medium mb-1">
              <span>{{ label }}</span>
              <span class="font-weight-bold">{{ done }} de {{ required }} créditos</span>
            </div>
            <v-progress-linear :model-value="done / required * 100" color="success" height="8" rounded :aria-label="`Créditos ${label.toLowerCase()}`"></v-progress-linear>
          </div>
          <v-chip v-if="summary.graduation" color="success" variant="tonal" prepend-icon="mdi-school-outline" class="font-weight-bold" @click="emit('change-page', 'graduation_plan')">
            Formatura prevista: fim de {{ summary.graduation }}
          </v-chip>
        </v-col>

        <v-col v-if="summary.mySchedule" cols="12" md="6">
          <h2 class="text-title-large font-weight-bold mb-3">Aulas de hoje, {{ summary.dayName.toLowerCase() }}</h2>
          <p v-if="summary.isBreak" class="text-body-medium text-medium-emphasis">Fora do período de aulas de {{ summary.semester }}.</p>
          <p v-else-if="!summary.classes.length" class="text-body-medium text-medium-emphasis">Nenhuma aula hoje na sua grade de {{ summary.semester }}.</p>
          <template v-else>
            <div v-for="item in summary.classes" :key="`${item.course_code}-${item.start_time}`" class="d-flex ga-3 py-2 border-b">
              <span class="font-weight-bold text-primary text-no-wrap">{{ item.start_time.slice(0, 5) }} às {{ item.end_time.slice(0, 5) }}</span>
              <span>
                {{ item.course_name }}
                <span class="d-flex align-center flex-wrap ga-2 text-medium-emphasis"><CampusChip :campus="item.campus" /> {{ formatRoom(item.room) || 'Sala a definir' }}</span>
              </span>
            </div>
          </template>
          <v-btn variant="text" color="primary" class="px-0 mt-2 text-none font-weight-bold" @click="emit('change-page', 'saved_schedules')">Ver minha grade e faltas</v-btn>
        </v-col>
      </v-row>

      <v-alert v-if="summary.nextStep" type="info" variant="tonal" icon="mdi-arrow-right-circle-outline" class="mt-4 rounded-lg">
        <div class="d-flex align-center justify-space-between flex-wrap ga-3">
          <span><strong>Próximo passo:</strong> {{ summary.nextStep.text }}</span>
          <v-btn color="primary" variant="flat" class="text-none font-weight-bold" @click="emit('change-page', summary.nextStep.page)">{{ summary.nextStep.button }}</v-btn>
        </div>
      </v-alert>
    </v-card>
  </div>
</template>

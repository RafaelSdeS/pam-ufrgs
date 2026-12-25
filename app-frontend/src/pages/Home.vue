<script setup>
import { computed } from 'vue'
import { useDisplay } from 'vuetify'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { isPlanStale, semesterLabel } from '../services/planService'
import { DAY_NAMES, dayIndex, formatRoom, sortItems } from '../utils/schedule'

const emit = defineEmits(['change-page'])
const { mobile } = useDisplay()

const summary = computed(() => {
  const course = curriculumService.selectedCourseRef.value
  const semester = dataService.getCurrentSemester()
  const done = dataService.getCompletedCreditsByType(course)
  const required = curriculumService.getGraduationRequirements(course)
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
      { label: 'Obrigatórios', done: done.mandatory, required: required.mandatory },
      { label: 'Eletivos', done: done.elective, required: required.elective }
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
  if (isStale) return { text: 'Suas disciplinas cursadas ou as eletivas do curso mudaram desde a última previsão de formatura.', button: 'Atualizar previsão', page: 'graduation_plan' }
  return null
}
</script>

<template>
  <div>
    <h1 class="text-headline-large font-weight-bold text-primary mb-4">
      Página Auxiliar à Matrícula na UFRGS
    </h1>

    <v-divider class="mb-6"></v-divider>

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
                <span class="text-medium-emphasis">· {{ formatRoom(item.room) || 'Sala a definir' }}{{ item.campus ? `, ${item.campus}` : '' }}</span>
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

    <v-card class="pa-4 pa-md-6 mb-6" elevation="2" rounded="lg">
      <v-row align="center">
        <v-col cols="12" md="10">
          <h2 class="text-headline-small mb-4">Bem-vindo à PAM!</h2>

          <p class="text-body-large text-medium-emphasis mb-4">
            Este é um portal auxiliar ao processo de matrícula de estudantes de graduação da UFRGS, no momento, restrito aos cursos de Ciência da Computação e Engenharia de Computação. Acessas agora uma página estática, tudo o que é feito é processado localmente no seu dispositivo, com uma exceção: ao usar o Assistente de IA, sua pergunta e suas disciplinas concluídas e desejadas são enviadas para serviços externos (Cloudflare e Groq) que geram a resposta. Fora isso, seus dados não saem do navegador.
          </p>

          <v-alert type="info" variant="tonal" border="start" class="mb-6">
            Acesse a <strong>Matriz Curricular</strong> para visualizar seu progresso e fazer upload do histórico, e depois utilize a seção <strong>Gerar Grade</strong> para montar sua grade letiva sem conflito de horários.
          </v-alert>

          <div class="d-flex flex-column flex-sm-row flex-wrap ga-3 w-100">
            <v-btn
              color="primary"
              :size="mobile ? 'default' : 'large'"
              :block="mobile"
              prepend-icon="mdi-sitemap"
              class="text-none font-weight-bold"
              @click="emit('change-page', 'curriculum')"
            >
              Ver Matriz e Histórico
            </v-btn>

            <v-btn
              color="secondary"
              variant="outlined"
              :size="mobile ? 'default' : 'large'"
              :block="mobile"
              prepend-icon="mdi-calendar-clock"
              class="text-none font-weight-bold"
              @click="emit('change-page', 'generate_schedules')"
            >
              Gerar Grade de Horários
            </v-btn>
          </div>
        </v-col>
      </v-row>
    </v-card>

    <!-- Card de Origem e Repositório -->
    <v-card class="pa-4 pa-md-6 glass-card border rounded-lg" elevation="2">
      <div class="d-flex align-center ga-3 mb-4">
        <v-avatar color="primary" variant="tonal" size="44">
          <v-icon color="primary" size="24">mdi-information-outline</v-icon>
        </v-avatar>
        <div>
          <h3 class="text-title-large font-weight-bold mb-0">Origem do Projeto e Código Aberto</h3>
          <p class="text-body-small text-medium-emphasis mb-0">Sobre a PAM - UFRGS (Página Auxiliar à Matrícula)</p>
        </div>
      </div>

      <p class="text-body-large text-medium-emphasis mb-4">
        A <strong>PAM - UFRGS</strong> nasceu para anestesiar a dor que o indivíduo que vos escreve sentia (e projetava em seus colegas) ao tentar montar uma grade de horários razoável numa virada de semestre. A opção de geração oferecida pelo portal de serviços oficial deixava a desejar em usabilidade, o que forçava alguém interessado a montar <em>manualmente</em> suas grades, tendo que alternar constantemente entre a página de turmas oferecidas e o seu editor de planilhas de preferência.
      </p>

      <p class="text-body-large text-medium-emphasis mb-4">
        Essa dor era tamanha que eu fui capaz de convencer dois grupos de pessoas distintos a orientarem trabalhos de disciplina em torno dela. No entanto, em ambos os casos, o cerne teve de ser degenerado para atender às especificações dos trabalhos. Na disciplina que então era chamada de Técnicas de Construção de Programas, em razão da tecnologia utilizada e dificuldade de distribuição. E depois, em Engenharia de Software, em razão da complexidade mínima, que era excessiva. O primeiro destes trabalhos (<a href="https://github.com/SW-Engineering-Courses-Karina-Kohl/tcp-20252-final-grupo_07" target="_blank" rel="noopener noreferrer" class="text-primary font-weight-medium text-decoration-none">acessível aqui</a>) é um predecessor espiritual. E o segundo (<a href="https://github.com/MagnusLazuta/PMA-portal-de-matricula-auxiliar" target="_blank" rel="noopener noreferrer" class="text-primary font-weight-medium text-decoration-none">acessível aqui</a>), teve seu código usado como base para este projeto. A adaptação do trabalho de disciplina para este projeto foi feita com auxílio de LLMs.
      </p>

      <p class="text-body-large text-medium-emphasis mb-4">
        Esta versão é uma continuação independente do <a href="https://github.com/vkveiga/pam-ufrgs" target="_blank" rel="noopener noreferrer" class="text-primary font-weight-medium text-decoration-none">projeto original de vkveiga</a>, autor do texto acima.
      </p>

      <v-divider class="my-4"></v-divider>

      <div class="d-flex flex-column flex-sm-row align-start align-sm-center justify-space-between ga-3 flex-wrap">
        <div class="d-flex align-center ga-2 flex-wrap">
          <v-icon color="text-medium-emphasis">mdi-github</v-icon>
          <span class="text-body-medium font-weight-medium">Repositório deste projeto no GitHub:</span>
          <a
            href="https://github.com/RafaelSdeS/pam-ufrgs"
            target="_blank"
            rel="noopener noreferrer"
            class="text-primary font-weight-bold text-decoration-none d-inline-flex align-center"
          >
            github.com/RafaelSdeS/pam-ufrgs
            <v-icon size="small" class="ml-1">mdi-open-in-new</v-icon>
          </a>
        </div>

        <v-btn
          color="primary"
          variant="tonal"
          prepend-icon="mdi-github"
          href="https://github.com/RafaelSdeS/pam-ufrgs"
          target="_blank"
          rel="noopener noreferrer"
          class="text-none font-weight-bold"
          :size="mobile ? 'small' : 'default'"
        >
          Acessar Repositório
        </v-btn>
      </div>
    </v-card>

    <!-- Card de Projetos Relacionados -->
    <v-card class="pa-4 pa-md-6 glass-card border rounded-lg" elevation="2">
      <div class="d-flex align-center ga-3 mb-4">
        <v-avatar color="secondary" variant="tonal" size="44">
          <v-icon color="secondary" size="24">mdi-link-variant</v-icon>
        </v-avatar>
        <div>
          <h3 class="text-title-large font-weight-bold mb-0">Projetos Relacionados</h3>
          <p class="text-body-small text-medium-emphasis mb-0">Outras alternativas de auxílio à matrícula</p>
        </div>
      </div>

      <p class="text-body-large text-medium-emphasis mb-4">
        Existem outros projetos similares focados em auxiliar a matrícula na UFRGS que merecem destaque, embora nenhum deles pareça ser <em>open-source</em>:
      </p>

      <ul class="text-body-large text-medium-emphasis mb-4 ml-6">
        <li class="mb-2">
          <strong><a href="https://schedule.arthurpadilha.com/" target="_blank" rel="noopener noreferrer" class="text-primary font-weight-medium text-decoration-none">UFRGS Schedule</a></strong>: Precedeu o nosso projeto no tempo (embora não a ideia em si) e oferece uma solução para o mesmo problema.
        </li>
        <li>
          <strong><a href="https://mindles.lucina.dev/" target="_blank" rel="noopener noreferrer" class="text-primary font-weight-medium text-decoration-none">Mindles</a></strong>: Surgiu depois, mas apresenta uma execução superior em muitas partes e oferece suporte a todos os cursos da UFRGS.
        </li>
      </ul>
    </v-card>
  </div>
</template>

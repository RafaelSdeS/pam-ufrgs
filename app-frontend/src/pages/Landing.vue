<script setup>
// Apresentação do projeto: é o que vê quem ainda não escolheu o curso, e depois fica em "Sobre a PAM".
// A grade e a previsão de exemplo são calculadas na hora, pelo mesmo código do resto do app.
import { computed, ref, watch } from 'vue'
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { predictionService } from '../services/predictionService'
import { scheduleGeneratorService } from '../services/scheduleGeneratorService'
import BetaNotice from '../components/BetaNotice.vue'
import { courseColors, dayIndex, formatDuration, layoutSchedule, scheduleStats, sectionToItems, SHIFTS, sortItems, timeToMinutes } from '../utils/schedule'

defineProps({ returning: Boolean }) // já escolheu o curso antes
const emit = defineEmits(['start'])

const COURSES = curriculumService.getCoursesList().map(({ code }) => ({ value: code, title: curriculumService.getCourseName(code) }))
const course = ref(curriculumService.getSelectedCourse())

// O exemplo é a 2ª etapa, a primeira em que o aluno escolhe as turmas.
const STAGE = 2
// Nomes curtos, que cabem no bloco. Se a etapa mudar, a disciplina nova aparece pelo código.
const SHORT_NAMES = {
  FIS01182: 'Física II', FIS01183: 'Física III', INF01075: 'Arquitetura de Computadores', INF01088: 'Teste de Software',
  INF01202: 'Algoritmos e Programação', INF01203: 'Estruturas de Dados', QUI01121: 'Química',
  MAT01354: 'Cálculo II', MAT01355: 'Álgebra Linear', MAT01375: 'Matemática Discreta', MAT02219: 'Probabilidade'
}
const DAY_SHIFTS = SHIFTS.slice(0, 2) // à noite quase não há turmas
const shift = ref('manha')
const optionIndex = ref(0)
watch([course, shift], () => { optionIndex.value = 0 })

const semester = computed(() => dataService.getCurrentSemester(course.value))
const sections = computed(() => dataService.getTurmas(course.value).filter(t =>
  curriculumService.matchesSelectedCurriculum(t.curriculums, course.value)))

const example = computed(() => {
  const preferred = SHIFTS.find(s => s.value === shift.value)
  const schedules = scheduleGeneratorService.generateRankedSchedules({
    selectedCourses: curriculumService.getCurriculumSubjects(course.value).filter(s => s.semester === STAGE),
    turmas: sections.value,
    restrictions: [{ restriction_type: 'preferred_window', start_time: preferred.start_time, end_time: preferred.end_time }],
    limit: 60
  }).map(option => sortItems(option.schedule.flatMap(section => sectionToItems(section, { isElective: false }))))
  // Só as que mudam o desenho: trocar uma turma por outra no mesmo horário pareceria não fazer nada.
  const byTimes = new Map()
  schedules.forEach(items => {
    const times = items.map(i => `${i.course_code} ${i.day_of_week} ${i.start_time}`).join()
    if (!byTimes.has(times)) byTimes.set(times, items)
  })
  const options = [...byTimes.values()]
  return { options, scale: layoutSchedule(options.flat()), colors: courseColors(options.flat()) }
})

const current = computed(() => {
  const { options, scale, colors } = example.value
  const items = options[optionIndex.value % options.length] || []
  const total = (scale.endHour - scale.startHour) * 60
  const count = {}
  return {
    stats: scheduleStats(items),
    blocks: items.map(item => {
      const start = timeToMinutes(item.start_time)
      count[item.course_code] = (count[item.course_code] || 0) + 1
      return {
        // A mesma aula da semana tem a mesma chave em todas as opções: por isso o bloco desliza.
        key: `${item.course_code}-${count[item.course_code]}`,
        name: SHORT_NAMES[item.course_code] || item.course_code,
        time: item.start_time.slice(0, 5),
        color: `bg-${colors[item.course_code]}`,
        style: {
          left: `${(dayIndex(item.day_of_week) - 1) / scale.days.length * 100}%`,
          width: `${100 / scale.days.length}%`,
          top: `${(start - scale.startHour * 60) / total * 100}%`,
          height: `${(timeToMinutes(item.end_time) - start) / total * 100}%`
        }
      }
    })
  }
})
const hours = computed(() => {
  const { startHour, endHour } = example.value.scale
  return Array.from({ length: endHour - startHour }, (_, i) => ({ hour: startHour + i, top: `${i / (endHour - startHour) * 100}%` }))
})

const defaultCreditLimit = computed(() => curriculumService.getCourseInfo(course.value).credit_limit)
const creditLimits = computed(() => [-8, -4, 0, 4].map(difference => defaultCreditLimit.value + difference))
const creditLimit = ref(defaultCreditLimit.value)
watch(defaultCreditLimit, limit => { creditLimit.value = limit })
const AREA_COLORS = { INF: 'course1', MAT: 'course2', FIS: 'course3', ENG: 'course7', ECP: 'course6', ELE: 'course6' }
const forecast = computed(() => predictionService.generateGraduationPlan({
  subjects: curriculumService.getCurriculumSubjects(course.value),
  electiveCreditsRemaining: curriculumService.getGraduationRequirements(course.value).elective,
  creditLimit: creditLimit.value
}).semesters.map(({ subjects }) => subjects.map(({ code, name, credits }) => ({
  name,
  label: code.startsWith('ELETIVA') ? 'Eletiva' : code.startsWith('ESTAGIO') ? 'Estágio' : /^(TCC|TG|PD)/.test(code) ? 'TCC' : code,
  color: `bg-${AREA_COLORS[code.slice(0, 3)] || 'course8'}`,
  height: `${Math.max(4, credits) * 9}px`
}))))

const FEATURES = [
  { title: 'Antes da matrícula', color: 'bg-course1', items: [
    ['Histórico', 'Carregue o arquivo do Portal do Aluno. A matriz mostra o que você já concluiu e o que está liberado.'],
    ['Preferências', 'Escolha turno e professores e bloqueie horários. Disciplinas opcionais entram só se couberem.'],
    ['Comparação', 'As opções aparecem em miniatura. Ordene por dias de aula, janelas ou horário de início.']
  ] },
  { title: 'Na matrícula', color: 'bg-course7', items: [
    ['Plano B', 'A turma lotou? Veja o que cabe no lugar dela.'],
    ['Eletivas que encaixam', 'Descubra quais eletivas cabem nos horários que sobraram.'],
    ['Aviso de mudança', 'A grade salva mostra se a turma mudou de horário, sala ou professor.'],
    ['Link da grade', 'Mande a sua para os colegas compararem.']
  ] },
  { title: 'Durante o semestre', color: 'bg-course3', items: [
    ['Aulas de hoje', 'Horário e sala logo na tela inicial.'],
    ['Faltas', 'Anote cada falta e veja quantas ainda pode ter na disciplina.'],
    ['Agenda e PDF', 'Leve a grade para a agenda do celular ou imprima.']
  ] }
]
</script>

<template>
  <div class="landing">
    <v-theme-provider theme="brand" with-background>
      <header class="band hero">
        <div>
          <img src="/logo-nome.svg" alt="PAM - UFRGS" class="logo">
          <h1>Sua grade da UFRGS, sem planilha</h1>
          <p class="lead">
            Diga quais disciplinas quer cursar. A PAM cruza as turmas de {{ semester }} e mostra as combinações sem conflito de horário, da melhor para a pior.
          </p>
          <fieldset>
            <legend>Qual é o seu curso?</legend>
            <label v-for="{ value, title } in COURSES" :key="value" class="choice">
              <input v-model="course" type="radio" name="curso" :value="value">
              <span>{{ title }}</span>
            </label>
          </fieldset>
          <BetaNotice :course-code="course" class="beta" />
          <v-btn color="course2" size="x-large" class="text-none cta" @click="emit('start', course)">
            {{ returning ? 'Voltar ao app' : 'Montar minha grade' }}
          </v-btn>
          <p class="small">Grátis e sem cadastro.</p>
        </div>

        <section aria-label="Exemplo de grade">
          <div class="demo-controls">
            <fieldset>
              <legend class="d-sr-only">Turno preferido</legend>
              <label v-for="{ value, title } in DAY_SHIFTS" :key="value" class="choice">
                <input v-model="shift" type="radio" name="turno" :value="value">
                <span>{{ title }}</span>
              </label>
            </fieldset>
            <v-btn variant="outlined" class="text-none" height="44" prepend-icon="mdi-shuffle-variant" :disabled="example.options.length < 2" @click="optionIndex++">Outra opção</v-btn>
          </div>
          <div class="days" aria-hidden="true">
            <span v-for="day in example.scale.days" :key="day.index">{{ day.name.slice(0, 3) }}</span>
          </div>
          <div class="week">
            <span v-for="{ hour, top } in hours" :key="hour" class="hour" :style="{ top }" aria-hidden="true">{{ hour }}h</span>
            <div class="blocks">
              <div v-for="block in current.blocks" :key="block.key" class="slot" :style="block.style">
                <div class="block" :class="block.color"><strong>{{ block.name }}</strong><span>{{ block.time }}</span></div>
              </div>
            </div>
          </div>
          <p class="small" aria-live="polite">
            {{ STAGE }}ª etapa de {{ course }}, com turmas reais de {{ semester }}:
            <strong>{{ current.stats.activeDays }} dias de aula{{ current.stats.gapMinutes ? ` e ${formatDuration(current.stats.gapMinutes)} de janela` : ', sem janela' }}</strong>.
          </p>
        </section>
      </header>
    </v-theme-provider>

    <section class="band surface">
      <div class="forecast-head">
        <div>
          <h2>Veja em que semestre você se forma</h2>
          <p>
            A Previsão de Formatura distribui o que falta pelos próximos semestres, respeitando os pré-requisitos e as eletivas que o curso exige. Dá para mover disciplinas e simular uma reprovação.
          </p>
          <fieldset>
            <legend>Créditos por semestre</legend>
            <label v-for="limit in creditLimits" :key="limit" class="choice">
              <input v-model="creditLimit" type="radio" name="creditos" :value="limit">
              <span>{{ limit }}</span>
            </label>
          </fieldset>
        </div>
        <p class="total" aria-live="polite"><strong>{{ forecast.length }}</strong> semestres para concluir {{ course }} do zero, com até {{ creditLimit }} créditos em cada um</p>
      </div>
      <div class="plan" tabindex="0" role="group" aria-label="Previsão semestre a semestre">
        <div v-for="(subjects, i) in forecast" :key="i" class="semester">
          <span class="semester-name">{{ i + 1 }}º</span>
          <div v-for="(subject, j) in subjects" :key="j" class="plan-block" :class="subject.color" :style="{ height: subject.height }" :title="subject.name">{{ subject.label }}</div>
        </div>
      </div>
    </section>

    <section class="band">
      <h2>Da matrícula ao fim do semestre</h2>
      <div class="columns">
        <div v-for="{ title, color, items } in FEATURES" :key="title">
          <h3>{{ title }}</h3>
          <div v-for="[name, text] in items" :key="name" class="feature" :class="color">
            <h4>{{ name }}</h4>
            <p>{{ text }}</p>
          </div>
        </div>
      </div>
    </section>

    <section class="band surface about">
      <div>
        <h2>Seus dados ficam com você</h2>
        <p>Histórico, grades e previsões ficam salvos só no seu navegador, e tudo é calculado no seu dispositivo.</p>
        <p>
          A exceção é o <strong>Assistente de IA</strong>: ao usá-lo, sua pergunta e suas disciplinas concluídas, dispensadas e desejadas são enviadas para serviços externos (Cloudflare e Groq), que geram a resposta.
        </p>
      </div>
      <div>
        <h2>De aluno para aluno</h2>
        <p>
          A PAM começou com <a href="https://github.com/vkveiga/pam-ufrgs" target="_blank" rel="noopener noreferrer">vkveiga</a>, que montava a grade à mão, entre a página de turmas e uma planilha. Esta versão é uma continuação independente, com o <a href="https://github.com/RafaelSdeS/pam-ufrgs" target="_blank" rel="noopener noreferrer">código aberto no GitHub</a>.
        </p>
        <details>
          <summary>A história, contada por quem começou</summary>
          <p>
            A <strong>PAM - UFRGS</strong> nasceu para anestesiar a dor que o indivíduo que vos escreve sentia (e projetava em seus colegas) ao tentar montar uma grade de horários razoável numa virada de semestre. A opção de geração oferecida pelo portal de serviços oficial deixava a desejar em usabilidade, o que forçava alguém interessado a montar <em>manualmente</em> suas grades, tendo que alternar constantemente entre a página de turmas oferecidas e o seu editor de planilhas de preferência.
          </p>
          <p>
            Essa dor era tamanha que eu fui capaz de convencer dois grupos de pessoas distintos a orientarem trabalhos de disciplina em torno dela. No entanto, em ambos os casos, o cerne teve de ser degenerado para atender às especificações dos trabalhos. Na disciplina que então era chamada de Técnicas de Construção de Programas, em razão da tecnologia utilizada e dificuldade de distribuição. E depois, em Engenharia de Software, em razão da complexidade mínima, que era excessiva. O primeiro destes trabalhos (<a href="https://github.com/SW-Engineering-Courses-Karina-Kohl/tcp-20252-final-grupo_07" target="_blank" rel="noopener noreferrer">acessível aqui</a>) é um predecessor espiritual. E o segundo (<a href="https://github.com/MagnusLazuta/PMA-portal-de-matricula-auxiliar" target="_blank" rel="noopener noreferrer">acessível aqui</a>), teve seu código usado como base para este projeto. A adaptação do trabalho de disciplina para este projeto foi feita com auxílio de LLMs.
          </p>
        </details>
        <details>
          <summary>Outros projetos de matrícula na UFRGS</summary>
          <p><a href="https://schedule.arthurpadilha.com/" target="_blank" rel="noopener noreferrer">UFRGS Schedule</a>: precedeu o nosso projeto no tempo (embora não a ideia em si) e oferece uma solução para o mesmo problema.</p>
          <p><a href="https://mindles.lucina.dev/" target="_blank" rel="noopener noreferrer">Mindles</a>: surgiu depois, mas apresenta uma execução superior em muitas partes e oferece suporte a todos os cursos da UFRGS.</p>
        </details>
      </div>
    </section>

    <v-theme-provider theme="brand" with-background>
      <footer class="band">
        <h2>Monte a grade do próximo semestre</h2>
        <v-btn color="course2" size="x-large" class="text-none cta" @click="emit('start', course)">
          {{ returning ? 'Voltar ao app' : 'Montar minha grade' }}
        </v-btn>
        <p class="small">Projeto independente, feito por alunos. Não é um site oficial da UFRGS.</p>
      </footer>
    </v-theme-provider>
  </div>
</template>

<style scoped>
.landing {
  --font-display: 'Rubik', sans-serif;
  font-family: var(--font-display);
  font-size: 1.0625rem;
  line-height: 1.55;
}
h1, h2, h3, h4, p, fieldset {
  margin: 0;
  padding: 0;
}
.band {
  padding: clamp(40px, 6vw, 84px) max(5vw, 16px, calc((100vw - 1240px) / 2));
}
.surface {
  background: rgb(var(--v-theme-surface));
}
h1 {
  font-size: clamp(2.25rem, 4.6vw, 3.5rem);
  line-height: 1.05;
  font-weight: 700;
  text-wrap: balance;
}
h2 {
  font-size: clamp(1.75rem, 3vw, 2.375rem);
  line-height: 1.1;
  font-weight: 700;
  text-wrap: balance;
  margin-bottom: 16px;
}
h3 {
  font-size: 1.25rem;
  font-weight: 600;
  margin-bottom: 12px;
}
p {
  max-width: 62ch;
}
a {
  color: rgb(var(--v-theme-primary));
  text-underline-offset: 3px;
}
.small {
  font-size: 0.9375rem;
}
.landing .beta {
  font-family: inherit !important; /* o v-alert e as classes de texto trazem a do resto do app */
  margin-top: 16px;
  max-width: 34rem;
}
.cta {
  margin: 24px 0 12px;
  font-weight: 600;
  letter-spacing: 0;
}
.landing .v-btn {
  border-radius: 10px;
}

/* Grupo de opções: rádios de verdade, com cara de botão */
fieldset {
  border: 0;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
legend {
  padding: 0;
  margin-bottom: 8px;
  font-weight: 500;
}
.choice {
  position: relative;
}
.choice input {
  position: absolute;
  inset: 0;
  width: 100%;
  opacity: 0;
  cursor: pointer;
}
.choice span {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  min-width: 52px;
  padding: 0 16px;
  border: 1px solid rgba(var(--v-theme-on-background), 0.45);
  border-radius: 10px;
  font-weight: 500;
  font-size: 1rem;
}
.choice input:checked + span {
  background: rgb(var(--v-theme-on-background));
  color: rgb(var(--v-theme-background));
  border-color: transparent;
}
.choice input:focus-visible + span,
.plan:focus-visible,
summary:focus-visible {
  outline: 3px solid rgb(var(--v-theme-course2));
  outline-offset: 2px;
}

.hero {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
  gap: clamp(32px, 5vw, 72px);
  align-items: center;
  padding-block: clamp(24px, 3.5vw, 48px);
}
.logo {
  display: block;
  height: 72px;
  margin: 0 0 clamp(20px, 4vw, 44px) -16px; /* o fundo do logo é da cor da faixa */
}
.lead {
  font-size: 1.1875rem;
  margin: 20px 0 28px;
}

.demo-controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 20px;
}
.days {
  display: flex;
  margin-left: 40px;
  font-weight: 500;
}
.days span {
  flex: 1;
  text-align: center;
  padding-bottom: 8px;
}
.week {
  position: relative;
  height: clamp(400px, 58vh, 560px);
  margin-bottom: 16px;
}
.hour {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px solid rgba(var(--v-theme-on-background), 0.18);
  font-size: 0.8125rem;
  line-height: 1;
  padding-top: 5px;
}
.blocks {
  position: absolute;
  inset: 0 0 0 40px;
}
.slot {
  position: absolute;
  padding: 2px;
  transition: all 0.55s cubic-bezier(0.3, 1.2, 0.4, 1);
}
/* Bloco baixo demais para o nome e a hora, que já está na linha ao lado: fica só o nome. */
.slot {
  container-type: size;
}
@container (max-height: 70px) {
  .block span {
    display: none;
  }
}
.block {
  height: 100%;
  border-radius: 8px;
  padding: 7px 5px;
  overflow: hidden;
  font-size: 0.875rem;
  line-height: 1.15;
}
.block strong {
  display: block;
  font-weight: 600;
  overflow-wrap: break-word;
  hyphens: auto;
}

.forecast-head {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: 24px 64px;
  align-items: end;
  margin-bottom: 36px;
}
.forecast-head fieldset {
  margin-top: 24px;
}
.total strong {
  display: block;
  font-size: clamp(5rem, 12vw, 9rem);
  line-height: 0.85;
  font-weight: 700;
  letter-spacing: -0.04em;
  color: rgb(var(--v-theme-primary));
  margin-bottom: 12px;
}
.plan {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 8px;
}
.semester {
  flex: 1 0 82px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.semester-name {
  font-weight: 600;
}
.plan-block {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  font-size: 0.8125rem;
  font-weight: 500;
}

.columns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-top: 28px;
}
.columns > div {
  display: flex;
  flex-direction: column;
}
.feature {
  flex: 1 0 auto; /* as três colunas terminam juntas */
  border-radius: 12px;
  padding: 18px 20px;
  margin-bottom: 8px;
}
.feature h4 {
  font-weight: 600;
  font-size: 1.1875rem;
  margin-bottom: 4px;
}

.about {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 40px 72px;
}
.about p {
  margin-bottom: 14px;
}
summary {
  cursor: pointer;
  font-weight: 500;
  padding-block: 9px;
}

@media (max-width: 960px) {
  .hero,
  .forecast-head,
  .columns,
  .about {
    grid-template-columns: minmax(0, 1fr);
  }
  .columns {
    gap: 28px;
  }
}
@media (max-width: 600px) {
  .days {
    margin-left: 28px;
  }
  .blocks {
    left: 28px;
  }
  .slot {
    padding: 1px;
  }
  .block {
    padding: 5px 4px;
    font-size: 0.75rem;
    border-radius: 6px;
  }
  .block span {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .slot {
    transition: none;
  }
}
</style>

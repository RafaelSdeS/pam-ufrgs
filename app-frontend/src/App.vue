<script setup>
import { ref, computed, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { dataService } from './services/dataService'
import { curriculumService } from './services/curriculumService'
import { snackbar, undoLastAction } from './composables/useSnackbar'
import { parseShareHash } from './utils/shareLink'

import SideBar from './components/SideBar.vue'
import Landing from './pages/Landing.vue'
import Home from './pages/Home.vue'
import GenerateSchedules from './pages/GenerateSchedules.vue'
import GeneratedSchedule from './pages/GeneratedSchedule.vue'
import CurriculumCanvas from './pages/CurriculumCanvas.vue'
import TurmasModal from './components/TurmasModal.vue'
import ElectivesModal from './components/ElectivesModal.vue'
import BetaNotice from './components/BetaNotice.vue'
import EntrySemesterSelect from './components/EntrySemesterSelect.vue'
import AiAssistantModal from './components/AiAssistantModal.vue'
import SavedSchedules from './pages/SavedSchedules.vue'
import GraduationPlan from './pages/GraduationPlan.vue'
import SavedGraduationPlans from './pages/SavedGraduationPlans.vue'
import SharedSchedule from './pages/SharedSchedule.vue'

const SNACKBAR_ICONS = { success: 'mdi-check-circle', warning: 'mdi-alert', error: 'mdi-alert-circle' }

const { mobile } = useDisplay()

const drawer = ref(!mobile.value)

watch(() => mobile.value, (isMobile) => {
  drawer.value = !isMobile
})

// A página fica no endereço ("#/previsao"), para Voltar e recarregar funcionarem.
const ROUTES = {
  home: '',
  landing: 'sobre',
  curriculum: 'matriz',
  generate_schedules: 'gerar-grade',
  generated_schedule: 'grades-geradas',
  saved_schedules: 'grades-salvas',
  graduation_plan: 'previsao',
  saved_graduation_plans: 'previsoes-salvas',
  shared_schedule: 'grade' // seguido dos dados da grade (utils/shareLink.js)
}
const hash = ref(window.location.hash)
window.addEventListener('hashchange', () => { hash.value = window.location.hash })
const courseChosen = ref(Boolean(localStorage.getItem('ufrgs_course_chosen')))
const currentPage = computed({
  // Quem ainda não escolheu o curso vê a apresentação no lugar da tela inicial.
  get: () => {
    const page = Object.keys(ROUTES).find(page => ROUTES[page] === hash.value.split('/')[1]) || 'home'
    return page === 'home' && !courseChosen.value ? 'landing' : page
  },
  set: (page) => {
    window.location.hash = `#/${ROUTES[page]}`
    hash.value = window.location.hash
  }
})
const showTurmasModal = ref(false)
const showElectivesModal = ref(false)
const showAiModal = ref(false)
const graduationPlanKey = ref(0)
const showCourseModal = ref(false)
const isChangingCourse = ref(false)
const turmasUpdateTrigger = ref(0)
const turmasInfo = computed(() => {
  turmasUpdateTrigger.value
  return dataService.getTurmasSourceInfo(curriculumService.selectedCourseRef.value)
})

const selectedCourse = curriculumService.selectedCourseRef
const coursesList = curriculumService.getCoursesList()
const modalSelectedCourse = ref(selectedCourse.value || 'CIC')
const modalEntrySemester = ref(null)
watch([showCourseModal, modalSelectedCourse], () => { modalEntrySemester.value = dataService.getEntrySemester(modalSelectedCourse.value) })

const currentCourseName = computed(() => {
  const found = coursesList.find(c => c.code === selectedCourse.value)
  return found ? found.name : 'Ciência da Computação (CIC)'
})

// Pergunta o curso a quem chega direto em uma tela que precisa dele. A apresentação já tem a própria
// pergunta, e uma grade recebida por link espera: só ao sair dela, já com o curso do link marcado.
watch(currentPage, (page, previous) => {
  if (page === 'shared_schedule') modalSelectedCourse.value = parseShareHash(hash.value)?.courseCode || modalSelectedCourse.value
  if (['shared_schedule', 'landing'].includes(page) || courseChosen.value) return
  isChangingCourse.value = false
  if (previous !== 'shared_schedule') modalSelectedCourse.value = selectedCourse.value || 'CIC'
  showCourseModal.value = true
}, { immediate: true })

watch(() => curriculumService.selectedCourseRef.value, () => {
  turmasUpdateTrigger.value++
  if (currentPage.value === 'generated_schedule') {
    currentPage.value = 'generate_schedules'
  }
})

const openCourseModal = () => {
  isChangingCourse.value = true
  modalSelectedCourse.value = selectedCourse.value || 'CIC'
  showCourseModal.value = true
}

const confirmCourseSelection = () => {
  curriculumService.setSelectedCourse(modalSelectedCourse.value)
  if (showCourseModal.value && modalEntrySemester.value) dataService.saveEntrySemester(modalEntrySemester.value)
  localStorage.setItem('ufrgs_course_chosen', 'true')
  courseChosen.value = true
  showCourseModal.value = false
  if (isChangingCourse.value) {
    window.location.reload()
  }
}

// Botão da apresentação: entra no app com o curso marcado nela.
const startWithCourse = (courseCode) => {
  isChangingCourse.value = courseChosen.value && courseCode !== selectedCourse.value
  modalSelectedCourse.value = courseCode
  currentPage.value = 'home'
  window.scrollTo(0, 0)
  confirmCourseSelection()
}

const navigateTo = (pageName) => {
  if (pageName === 'graduation_plan') graduationPlanKey.value++
  currentPage.value = pageName
}

// O "Desfazer" mexe no estado da tela que mostrou o aviso.
watch([currentPage, graduationPlanKey], () => { snackbar.onUndo = null })

const refreshTurmasInfo = () => {
  turmasUpdateTrigger.value++
}

const clearAllBrowserData = () => {
  if (confirm('Deseja realmente limpar todos os seus dados salvos no navegador (histórico de disciplinas concluídas, restrições, interesses e turmas personalizadas)?')) {
    dataService.clearUserData()
    window.location.reload()
  }
}

const importInput = ref(null)

const exportBrowserData = () => {
  const url = URL.createObjectURL(new Blob([dataService.exportUserData()], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'pam-ufrgs-backup.json'
  a.click()
  URL.revokeObjectURL(url)
}

const importBrowserData = async (event) => {
  const file = event.target.files?.[0]
  event.target.value = '' // permite escolher o mesmo arquivo de novo
  if (!file || !confirm('Importar este backup substitui todos os seus dados atuais da PAM neste navegador. Continuar?')) return
  try {
    dataService.importUserData(await file.text())
    window.location.reload()
  } catch (e) {
    alert(e.message)
  }
}
</script>

<template>
  <v-app>
    <!-- Barra Lateral Original (SideBar) -->
    <SideBar
      v-if="currentPage !== 'landing'"
      v-model="drawer"
      :current-page="currentPage"
      :current-course-name="currentCourseName"
      @change-page="navigateTo"
      @open-turmas-modal="showTurmasModal = true"
      @open-electives-modal="showElectivesModal = true"
      @open-ai-modal="showAiModal = true"
      @open-course-modal="openCourseModal"
      @clear-browser-data="clearAllBrowserData"
      @export-browser-data="exportBrowserData"
      @import-browser-data="importInput.click()"
    />
    <input
      ref="importInput"
      type="file"
      accept=".json,application/json"
      class="d-none"
      @change="importBrowserData"
    />

    <!-- Barra Superior Global -->
    <v-app-bar v-if="currentPage !== 'landing'" elevation="1" class="px-2 px-md-3" height="68">
      <v-app-bar-nav-icon
        v-if="mobile"
        aria-label="Abrir menu"
        @click="drawer = !drawer"
      ></v-app-bar-nav-icon>

      <v-toolbar-title class="font-weight-bold d-flex align-center ga-2 mr-2 mr-md-4" :class="mobile ? 'text-title-medium' : 'text-title-large'" style="flex: 0 1 auto;">
        <span class="d-flex align-center ga-2 brand-name"><img src="/logo.svg" alt="" height="36">PAM - UFRGS</span>
      </v-toolbar-title>

      <!-- Botão para Trocar Curso no Topo (Desktop) -->
      <div v-if="!mobile" class="d-flex align-center">
        <v-btn
          variant="outlined"
          color="primary"
          rounded="lg"
          size="small"
          prepend-icon="mdi-school-outline"
          class="font-weight-bold"
          @click="openCourseModal"
        >
          Curso: {{ currentCourseName }} (Trocar Curso)
        </v-btn>
      </div>
      <!-- Botão para Trocar Curso no Topo (Mobile Compacto) -->
      <div v-else class="d-flex align-center">
        <v-btn
          variant="outlined"
          color="primary"
          rounded="lg"
          size="small"
          class="font-weight-bold px-2"
          @click="openCourseModal"
        >
          <v-icon icon="mdi-school-outline" size="small" class="mr-1"></v-icon>
          {{ selectedCourse || 'CIC' }}
        </v-btn>
      </div>

      <v-spacer></v-spacer>

      <div class="d-flex align-center ga-1 ga-md-2">
        <v-btn
          v-if="!mobile"
          variant="tonal"
          color="primary"
          rounded="lg"
          size="small"
          prepend-icon="mdi-calendar-sync"
          @click="showTurmasModal = true"
        >
          Última atualização das turmas {{ turmasInfo.courseCode }}: {{ turmasInfo.date }}
        </v-btn>
        <v-btn
          v-else
          variant="tonal"
          color="primary"
          icon="mdi-calendar-sync"
          size="small"
          @click="showTurmasModal = true"
          title="Status das turmas"
        ></v-btn>
      </div>
    </v-app-bar>

    <!-- Conteúdo Principal -->
    <v-main>
      <Landing v-if="currentPage === 'landing'" :returning="courseChosen" @start="startWithCourse" />
      <v-container v-else fluid class="pa-4 pa-md-6">
        <Home
          v-if="currentPage === 'home'"
          :key="graduationPlanKey"
          @change-page="navigateTo"
        />

        <GenerateSchedules
          v-else-if="currentPage === 'generate_schedules'"
          :key="turmasUpdateTrigger"
          @go-generate-schedule="currentPage = 'generated_schedule'"
        />

        <GeneratedSchedule
          v-else-if="currentPage === 'generated_schedule'"
          @back="currentPage = 'generate_schedules'"
        />

        <CurriculumCanvas
          v-else-if="currentPage === 'curriculum'"
          @change-page="currentPage = $event"
        />

        <SavedSchedules
          v-else-if="currentPage === 'saved_schedules'"
          @change-page="navigateTo"
        />

        <GraduationPlan
          v-else-if="currentPage === 'graduation_plan'"
          :key="graduationPlanKey"
          @change-page="navigateTo"
        />

        <SavedGraduationPlans
          v-else-if="currentPage === 'saved_graduation_plans'"
          @change-page="navigateTo"
        />

        <SharedSchedule
          v-else-if="currentPage === 'shared_schedule'"
          :link="hash"
          @change-page="navigateTo"
        />
      </v-container>
    </v-main>

    <!-- Modal de Seleção de Curso -->
    <v-dialog v-model="showCourseModal" persistent max-width="480">
      <v-card class="rounded-xl p-4">
        <v-card-title class="text-title-large font-weight-bold d-flex align-center ga-2 pt-4 px-6">
          <v-icon color="primary">mdi-school</v-icon>
          Selecione o seu Curso
        </v-card-title>
        <v-card-subtitle class="px-6 pt-1 text-body-medium">
          As disciplinas e turmas oferecidas serão filtradas para o curso escolhido.
        </v-card-subtitle>
        <v-card-text class="px-6 py-4">
          <v-radio-group v-model="modalSelectedCourse" class="mt-2">
            <v-card
              v-for="curso in coursesList"
              :key="curso.code"
              variant="outlined"
              :color="modalSelectedCourse === curso.code ? 'primary' : ''"
              class="mb-3 rounded-lg cursor-pointer transition-all"
              @click="modalSelectedCourse = curso.code"
            >
              <v-card-text class="d-flex align-center py-3">
                <v-radio :value="curso.code" color="primary" class="mr-2"></v-radio>
                <div class="font-weight-bold text-body-large">{{ curso.name }}</div>
              </v-card-text>
            </v-card>
          </v-radio-group>
          <BetaNotice :course-code="modalSelectedCourse" />
          <EntrySemesterSelect v-model="modalEntrySemester" :course-code="modalSelectedCourse" />
        </v-card-text>
        <v-card-actions class="px-6 pb-5 pt-0 justify-end">
          <v-btn
            color="primary"
            variant="elevated"
            class="px-6 font-weight-bold rounded-lg text-none"
            @click="confirmCourseSelection"
          >
            Confirmar e Continuar
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Modal para Atualização de Turmas .CSV -->
    <TurmasModal
      v-model="showTurmasModal"
      @turmas-updated="refreshTurmasInfo"
    />

    <!-- Modal de Gerenciamento de Eletivas -->
    <ElectivesModal
      v-model="showElectivesModal"
      @updated="graduationPlanKey++"
    />

    <!-- Modal do Assistente de IA -->
    <AiAssistantModal v-model="showAiModal" />

    <!-- Aviso único do app: qualquer tela mostra um com showSnackbar() -->
    <v-snackbar
      :key="snackbar.id"
      v-model="snackbar.show"
      :color="snackbar.color"
      :timeout="snackbar.onUndo ? 10000 : 5000"
      location="bottom right"
      class="rounded-lg"
    >
      <div class="d-flex align-center font-weight-medium">
        <v-icon :icon="SNACKBAR_ICONS[snackbar.color] || 'mdi-information'" class="mr-2" size="large"></v-icon>
        {{ snackbar.text }}
      </div>
      <template v-slot:actions>
        <v-btn v-if="snackbar.onUndo" variant="outlined" size="small" prepend-icon="mdi-undo" class="font-weight-bold" @click="undoLastAction">Desfazer</v-btn>
        <v-btn variant="text" size="small" class="font-weight-bold" @click="snackbar.show = false">Fechar</v-btn>
      </template>
    </v-snackbar>
  </v-app>
</template>

<style scoped>
.brand-name {
  font-family: 'Rubik', sans-serif;
}
</style>

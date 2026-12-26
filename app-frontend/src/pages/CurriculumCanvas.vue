<script setup>
import { ref, computed, nextTick, onMounted, watch } from 'vue'
import { useTheme, useDisplay } from 'vuetify'
import { dataService } from '../services/dataService'
import { pdfParserService } from '../services/pdfParserService'
import { curriculumService } from '../services/curriculumService'

import { calculateSubjectStatuses, studentSemester } from '../utils/requirements'
import { showSnackbar } from '../composables/useSnackbar'
import { matchCourse } from '../utils/searchUtils'
import { getCourseCampus } from '../data/courseCampus'

const emit = defineEmits(['change-page'])
const { mobile } = useDisplay()

const canvasViewMode = ref(mobile.value ? 'list' : 'canvas')
const selectedSemesterTab = ref('1')

watch(() => mobile.value, (val) => {
  canvasViewMode.value = val ? 'list' : 'canvas'
})

// Reactive States
const rawSubjects = ref([])
const completedSubjectIds = ref([])
const loading = ref(false)
const searchQuery = ref('')
const searchText = computed(() => (searchQuery.value || '').trim()) // o "x" do campo deixa null
const selectedSubjectId = ref(null)

// Edit Mode States
const isEditMode = ref(false)
const tempCompletedSubjectIds = ref([])
const pdfInputRef = ref(null)
const importResult = ref(null) // { added, alreadyMarked, unrecognized, previous }
const importExtraCredits = ref(0)
const uploadingPdf = ref(false)
const showPdfModal = ref(false)

const theme = useTheme()

// Viewport and Canvas Elements
const viewportRef = ref(null)
const panX = ref(10)
const panY = ref(10)
const zoom = ref(0.7)
const isDragging = ref(false)
const dragStart = ref({ x: 0, y: 0 })

// Deterministic Grid Dimensions
const cardWidth = 260
const cardHeight = 115
const cardGap = 25
const cardStride = cardHeight + cardGap // 140px

const columnWidth = 260
const columnGap = 60
const columnStride = columnWidth + columnGap // 320px

const marginX = 50
const marginY = 80

const selectedCourse = curriculumService.selectedCourseRef

// Academic status colors (hoisted function)
function getStatusConfig(status) {
  switch (status) {
    case 'completed':
      return { color: 'success', icon: 'mdi-check-circle', border: 'rgba(var(--v-theme-success), 0.6)', bg: 'bg-emerald', badge: 'Concluída', borderClass: '' }
    case 'available':
      return { color: 'info', icon: 'mdi-star-circle', border: 'rgba(var(--v-theme-info), 0.6)', bg: 'bg-available', badge: 'Disponível', borderClass: '' }
    case 'waived':
      return { color: 'course8', icon: 'mdi-minus-circle-outline', border: 'rgba(var(--v-theme-course8), 0.6)', bg: 'bg-waived', badge: 'Dispensada', borderClass: '' }
    case 'blocked':
    default:
      return { color: 'error', icon: 'mdi-lock-outline', border: 'rgba(var(--v-theme-error), 0.5)', bg: 'bg-error-suttle', badge: 'Bloqueada', borderClass: '' }
  }
}

// 1. Process local data from selected curriculum
const localSubjectsMap = computed(() => {
  // As dispensadas também aparecem; nas outras, vale o limiar de créditos do aluno.
  const subjects = [...curriculumService.getCurriculumSubjects(selectedCourse.value), ...dataService.getStudentSubjects(selectedCourse.value)]
  return Object.fromEntries(subjects.map(item => [item.code, item]))
})

// 2. Load Local Data
const loadData = async () => {
  loading.value = true
  try {
    rawSubjects.value = Object.values(localSubjectsMap.value)
    completedSubjectIds.value = dataService.getCompletedCourses()
  } catch (err) {
    console.warn('Erro ao carregar dados:', err)
  } finally {
    loading.value = false
    setupLayout()
  }
}

// Edit Mode control functions
const startEditing = () => {
  isEditMode.value = true
  tempCompletedSubjectIds.value = [...completedSubjectIds.value]
}

const cancelEditing = () => {
  isEditMode.value = false
  tempCompletedSubjectIds.value = []
  updateGridStatuses(completedSubjectIds.value)
}

const saveCompletions = async () => {
  loading.value = true
  try {
    dataService.saveCompletedCourses(tempCompletedSubjectIds.value)
    completedSubjectIds.value = [...tempCompletedSubjectIds.value]
    isEditMode.value = false
  } catch (error) {
    console.error('Erro ao salvar conclusões:', error)
    showSnackbar('Erro ao salvar as disciplinas concluídas.', 'error')
  } finally {
    loading.value = false
  }
}

const triggerPdfUpload = () => {
  showPdfModal.value = true
}

const handlePdfUpload = async (event) => {
  const file = event.target.files[0]
  if (!file) return

  event.target.value = ''

  uploadingPdf.value = true
  loading.value = true
  try {
    const result = await pdfParserService.parseTranscript(file)
    if (result.error === 'empty_pdf') {
      showSnackbar('O arquivo PDF não possui texto selecionável (é uma imagem ou escaneado). Por favor, salve o Histórico como HTML (Ctrl+S) ou gere um PDF com texto.', 'warning')
      return
    }
    if (result.error === 'session_expired') {
      showSnackbar('O arquivo HTML indica que sua sessão expirou no Portal antes do salvamento ("Sua sessão expirou"). Faça login e salve a página novamente.', 'warning')
      return
    }
    if (result.totalFound === 0 && !result.unrecognized.length) {
      showSnackbar('Nenhuma disciplina aprovada foi encontrada no arquivo. Verifique se carregou o Histórico do Curso correto.', 'warning')
      return
    }

    // Soma ao que já estava marcado: o que foi marcado à mão não pode sumir.
    const previous = dataService.getCompletedCourses()
    const added = result.courses.filter(c => !previous.includes(c.code))
    setCompletedCourses([...previous, ...added.map(c => c.code)])
    importExtraCredits.value = dataService.getExtraElectiveCredits()
    importResult.value = { added, alreadyMarked: result.courses.length - added.length, unrecognized: result.unrecognized, previous }
  } catch (error) {
    console.error('Erro ao processar o arquivo:', error)
    showSnackbar('Erro ao processar o arquivo. Verifique se é um PDF ou HTML válido.', 'error')
  } finally {
    uploadingPdf.value = false
    loading.value = false
  }
}

const setCompletedCourses = (codes) => {
  dataService.saveCompletedCourses(codes)
  completedSubjectIds.value = dataService.getCompletedCourses()
  updateGridStatuses(completedSubjectIds.value)
}

const undoImport = () => {
  setCompletedCourses(importResult.value.previous)
  importResult.value = null
}

const confirmImport = () => {
  if (importResult.value.unrecognized.length) dataService.saveExtraElectiveCredits(importExtraCredits.value)
  setCompletedCourses(completedSubjectIds.value)
  importResult.value = null
  focusStudentSemester()
}

const completedElectiveCredits = (completedList) => dataService.getCompletedCreditsByType(null, completedList).elective

const completedMandatoryCredits = (completedList) => {
  const completedSet = new Set(completedList.map(c => String(c).toUpperCase()))
  return rawSubjects.value.reduce((sum, s) => {
    return completedSet.has(String(s.code || s.id).toUpperCase()) ? sum + (s.credits || 0) : sum
  }, 0)
}

// Usados na tooltip pra explicar bloqueios por limiar de créditos (min_credits_required /
// min_elective_credits_required), que não aparecem na lista de pré-requisitos.
const currentMandatoryCredits = computed(() => completedMandatoryCredits(isEditMode.value ? tempCompletedSubjectIds.value : completedSubjectIds.value))
const currentElectiveCreditsTotal = computed(() => completedElectiveCredits(isEditMode.value ? tempCompletedSubjectIds.value : completedSubjectIds.value))

const getStatuses = (completedList) => ({
  ...Object.fromEntries(dataService.getWaivedCourses(null, completedList).map(code => [code, 'waived'])),
  ...calculateSubjectStatuses(dataService.getStudentSubjects(null, completedList), completedList, completedElectiveCredits(completedList))
})
const hasWaived = computed(() => subjectsWithCoords.value.some(s => s.status === 'waived'))

const updateGridStatuses = (completedList) => {
  const statuses = getStatuses(completedList)
  subjectsWithCoords.value = subjectsWithCoords.value.map(s => {
    const st = statuses[s.id] || 'blocked'
    return {
      ...s,
      status: st,
      statusConfig: getStatusConfig(st)
    }
  })
}

const toggleSubjectCompletion = (subject) => {
  const code = subject.code
  const isCompleted = tempCompletedSubjectIds.value.includes(code)

  if (isCompleted) {
    // Unmark the clicked course (and its equivalent, if any)
    tempCompletedSubjectIds.value = dataService.withoutCompletedCourse(tempCompletedSubjectIds.value, code)
  } else {
    // Just mark the clicked course as completed
    tempCompletedSubjectIds.value.push(code)
  }
  updateGridStatuses(tempCompletedSubjectIds.value)
}

// 3. Setup Grid Coordinates and Layout
const maxRowsCount = ref(1)
const maxSemester = ref(10)
const subjectsWithCoords = ref([])

const setupLayout = () => {
  const semestersGroups = {}
  let maxSem = 10

  rawSubjects.value.forEach(subject => {
    const sem = subject.semester || 1
    if (sem > maxSem) maxSem = sem
    if (!semestersGroups[sem]) semestersGroups[sem] = []
    semestersGroups[sem].push(subject)
  })

  const statuses = getStatuses(completedSubjectIds.value)
  maxSemester.value = maxSem

  let maxRows = 0
  const tempSubjects = []

  // Calculate deterministic mathematical coordinates for each subject
  Object.keys(semestersGroups).forEach(semKey => {
    const sem = parseInt(semKey)
    const list = semestersGroups[sem]
    if (list.length > maxRows) maxRows = list.length

    list.forEach((subject, rowIndex) => {
      const x = (sem - 1) * columnStride + marginX
      const y = rowIndex * cardStride + marginY
      const st = statuses[subject.id] || 'blocked'

      tempSubjects.push({
        ...subject,
        status: st,
        statusConfig: getStatusConfig(st),
        x,
        y,
        col: sem - 1,
        row: rowIndex,
        isHighlighted: false,
        isDimmed: false
      })
    })
  })

  maxRowsCount.value = maxRows
  subjectsWithCoords.value = tempSubjects

  nextTick(focusStudentSemester)
}

// Leva a tela ao semestre em que o aluno está, com letra legível. No quadro, o semestre anterior
// fica à esquerda, quando cabe, para dar para ver os pré-requisitos.
const focusStudentSemester = () => {
  const semester = studentSemester(subjectsWithCoords.value, Object.fromEntries(subjectsWithCoords.value.map(s => [s.id, s.status])))
  selectedSemesterTab.value = String(semester)
  if (!viewportRef.value) return
  const width = viewportRef.value.clientWidth
  zoom.value = 0.9
  const fitsTwo = width >= 2 * columnStride * zoom.value
  const first = Math.max(1, fitsTwo ? semester - 1 : semester)
  const lastPanX = width - canvasWidth.value * zoom.value // não passa do fim da matriz
  panX.value = Math.min(0, Math.max(lastPanX, -((first - 1) * columnStride + marginX / 2) * zoom.value))
  panY.value = 24 // abaixo da dica
}

// Virtual total dimensions of canvas
const canvasWidth = computed(() => maxSemester.value * columnStride + marginX + 100)
const canvasHeight = computed(() => maxRowsCount.value * cardStride + marginY + 50)

const subjectsBySemester = computed(() => {
  const map = {}
  subjectsWithCoords.value.forEach(s => {
    const sem = s.semester || 1
    if (!map[sem]) map[sem] = []
    map[sem].push(s)
  })
  return map
})

// No modo lista, a busca vale para todos os semestres, não só para a aba aberta.
const listedSubjects = computed(() => searchText.value
  ? subjectsWithCoords.value.filter(s => matchCourse(s, searchText.value))
  : subjectsBySemester.value[Number(selectedSemesterTab.value)] || [])

const getSubjectStatus = (item) => {
  if (tempCompletedSubjectIds.value.includes(item.code)) return 'completed'
  return item.status || 'blocked'
}

// 4. SVG Prerequisite Connections
const connections = computed(() => {
  const list = []
  const map = new Map()
  subjectsWithCoords.value.forEach(s => {
    map.set(s.id, s)
    if (s.code) map.set(s.code, s)
  })

  subjectsWithCoords.value.forEach(target => {
    const prereqs = target.prerequisites || []
    prereqs.forEach(prereqId => {
      const source = map.get(prereqId)
      if (source) {
        const x1 = source.x + cardWidth
        const y1 = source.y + cardHeight / 2
        const x2 = target.x
        const y2 = target.y + cardHeight / 2

        let path = ''
        const deltaCol = target.col - source.col
        
        if (deltaCol > 1) {
          const x_chan1 = x1 + 30
          const x_chan2 = x2 - 30
          const gapIndex = source.row > target.row ? source.row - 1 : source.row
          const y_chan = gapIndex * cardStride + marginY + cardHeight + cardGap / 2
          const R = 12
          const dirY = y_chan > y1 ? 1 : -1
          const dirY2 = y2 > y_chan ? 1 : -1
          
          path = `M ${x1} ${y1} ` +
                 `L ${x_chan1 - R} ${y1} ` +
                 `Q ${x_chan1} ${y1}, ${x_chan1} ${y1 + dirY * R} ` +
                 `L ${x_chan1} ${y_chan - dirY * R} ` +
                 `Q ${x_chan1} ${y_chan}, ${x_chan1 + R} ${y_chan} ` +
                 `L ${x_chan2 - R} ${y_chan} ` +
                 `Q ${x_chan2} ${y_chan}, ${x_chan2} ${y_chan + dirY2 * R} ` +
                 `L ${x_chan2} ${y2 - dirY2 * R} ` +
                 `Q ${x_chan2} ${y2}, ${x_chan2 + R} ${y2} ` +
                 `L ${x2} ${y2}`
        } else {
          const controlOffset = 50
          path = `M ${x1} ${y1} C ${x1 + controlOffset} ${y1}, ${x2 - controlOffset} ${y2}, ${x2} ${y2}`
        }

        list.push({
          id: `${source.id}-${target.id}`,
          sourceId: source.id,
          targetId: target.id,
          path
        })
      }
    })
  })
  return list
})

const getPredecessors = (subjectId, visited = new Set()) => {
  const current = subjectsWithCoords.value.find(s => s.id === subjectId)
  if (!current) return visited

  const prereqs = current.prerequisites || []
  prereqs.forEach(pid => {
    const parent = subjectsWithCoords.value.find(s => s.code === pid || s.id === pid)
    if (parent && !visited.has(parent.id)) {
      visited.add(parent.id)
      getPredecessors(parent.id, visited)
    }
  })
  return visited
}

const getSuccessors = (subjectId, visited = new Set()) => {
  subjectsWithCoords.value.forEach(candidate => {
    const prereqs = candidate.prerequisites || []
    const isDependent = prereqs.some(pid => pid === subjectId || (subjectsWithCoords.value.find(s => s.id === subjectId)?.code === pid))
    
    if (isDependent && !visited.has(candidate.id)) {
      visited.add(candidate.id)
      getSuccessors(candidate.id, visited)
    }
  })
  return visited
}

const activeConnections = ref(new Set())

const activeConnectionPaths = computed(() => {
  const activeSet = activeConnections.value
  if (!activeSet || activeSet.size === 0) return []
  return connections.value.filter(c => activeSet.has(c.id))
})

const updateHighlights = () => {
  const search = searchText.value
  const selectedId = selectedSubjectId.value

  const newActive = new Set()

  if (!search && !selectedId) {
    subjectsWithCoords.value.forEach(s => {
      if (s.isHighlighted) s.isHighlighted = false
      if (s.isDimmed) s.isDimmed = false
    })
    activeConnections.value = newActive
    return
  }

  const relatedIds = new Set()
  if (selectedId) {
    relatedIds.add(selectedId)
    getPredecessors(selectedId).forEach(id => relatedIds.add(id))
  }

  subjectsWithCoords.value.forEach(s => {
    const matchesSearch = !search || matchCourse(s, search)
    let newHighlighted = false
    let newDimmed = false

    if (selectedId) {
      const isRelated = relatedIds.has(s.id)
      newHighlighted = isRelated && matchesSearch
      newDimmed = !isRelated || !matchesSearch
    } else {
      newHighlighted = matchesSearch
      newDimmed = !matchesSearch
    }

    if (s.isHighlighted !== newHighlighted) s.isHighlighted = newHighlighted
    if (s.isDimmed !== newDimmed) s.isDimmed = newDimmed
  })

  if (selectedId) {
    connections.value.forEach(conn => {
      if (relatedIds.has(conn.sourceId) && relatedIds.has(conn.targetId)) {
        newActive.add(conn.id)
      }
    })
  }
  activeConnections.value = newActive
}

let rafId = null
const onMouseDown = (e) => {
  if (e.button !== 0) return
  isDragging.value = true
  dragStart.value = { x: e.clientX - panX.value, y: e.clientY - panY.value }
  viewportRef.value.style.cursor = 'grabbing'
}

const onMouseMove = (e) => {
  if (!isDragging.value) return
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    panX.value = e.clientX - dragStart.value.x
    panY.value = e.clientY - dragStart.value.y
    rafId = null
  })
}

const onMouseUp = () => {
  isDragging.value = false
  if (viewportRef.value) {
    viewportRef.value.style.cursor = 'grab'
  }
}

let initialPinchDistance = 0
let initialPinchZoom = 0.7

const onTouchStart = (e) => {
  if (e.touches.length === 1) {
    isDragging.value = true
    const touch = e.touches[0]
    dragStart.value = { x: touch.clientX - panX.value, y: touch.clientY - panY.value }
  } else if (e.touches.length === 2) {
    isDragging.value = false
    const [t1, t2] = [e.touches[0], e.touches[1]]
    initialPinchDistance = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY)
    initialPinchZoom = zoom.value
  }
}

const onTouchMove = (e) => {
  if (e.touches.length === 1 && isDragging.value) {
    if (rafId) return
    const touch = e.touches[0]
    rafId = requestAnimationFrame(() => {
      panX.value = touch.clientX - dragStart.value.x
      panY.value = touch.clientY - dragStart.value.y
      rafId = null
    })
  } else if (e.touches.length === 2 && initialPinchDistance > 0) {
    if (rafId) return
    const [t1, t2] = [e.touches[0], e.touches[1]]
    const currentDistance = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY)
    rafId = requestAnimationFrame(() => {
      const rect = viewportRef.value.getBoundingClientRect()
      zoomAt(initialPinchZoom * currentDistance / initialPinchDistance, (t1.clientX + t2.clientX) / 2 - rect.left, (t1.clientY + t2.clientY) / 2 - rect.top)
      rafId = null
    })
  }
}

const onTouchEnd = (e) => {
  if (e.touches.length === 0) {
    isDragging.value = false
    initialPinchDistance = 0
  }
}

// Muda o zoom mantendo no lugar o ponto (x, y) do quadro.
const zoomAt = (newZoom, x, y) => {
  const clamped = Math.min(Math.max(newZoom, 0.3), 2.0)
  const ratio = clamped / zoom.value
  panX.value = x - (x - panX.value) * ratio
  panY.value = y - (y - panY.value) * ratio
  zoom.value = clamped
}

const onWheel = (e) => {
  e.preventDefault()
  const rect = viewportRef.value.getBoundingClientRect()
  zoomAt(zoom.value * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - rect.left, e.clientY - rect.top)
}

const zoomAtCenter = (factor) => zoomAt(zoom.value * factor, viewportRef.value.clientWidth / 2, viewportRef.value.clientHeight / 2)

const handleFitView = () => {
  if (!viewportRef.value) return
  const vWidth = viewportRef.value.clientWidth
  const vHeight = viewportRef.value.clientHeight

  const scaleX = vWidth / canvasWidth.value
  const scaleY = vHeight / canvasHeight.value
  const newZoom = Math.max(0.3, Math.min(scaleX, scaleY) * 0.9)

  zoom.value = newZoom
  panX.value = (vWidth - canvasWidth.value * newZoom) / 2
  panY.value = (vHeight - canvasHeight.value * newZoom) / 2
}

const selectSubject = (id) => {
  if (selectedSubjectId.value === id) {
    selectedSubjectId.value = null // Deseleciona
  } else {
    selectedSubjectId.value = id
  }
}

const clearSelection = (e) => {
  // Clear only if clicking on empty canvas background
  if (e.target.classList.contains('canvas-background') || e.target.classList.contains('canvas-grid')) {
    selectedSubjectId.value = null
  }
}

// Watchers
watch([searchQuery, selectedSubjectId], () => {
  updateHighlights()
})

watch(() => selectedCourse.value, () => {
  isEditMode.value = false
  tempCompletedSubjectIds.value = []
  searchQuery.value = ''
  selectedSubjectId.value = null
  loadData()
})

onMounted(() => {
  loadData()
})

// O quadro só existe no modo "Grade 2D": quem começa pela lista só o vê ao trocar.
watch(viewportRef, (el) => { if (el) focusStudentSemester() })

// Carga horária
const getWorkload = (s) => {
  return s.carga_horaria ? `${s.carga_horaria}h` : `${(s.credits || 4) * 15}h`
}

const miniViewportRect = computed(() => {
  if (!viewportRef.value) return { x: 0, y: 0, w: 0, h: 0 }
  const vWidth = viewportRef.value.clientWidth
  const vHeight = viewportRef.value.clientHeight
  
  return {
    x: Math.max(0, -panX.value / zoom.value),
    y: Math.max(0, -panY.value / zoom.value),
    w: Math.min(canvasWidth.value, vWidth / zoom.value),
    h: Math.min(canvasHeight.value, vHeight / zoom.value)
  }
})
</script>

<template>
  <v-container fluid class="pa-0 fill-height d-flex flex-column">
    <!-- Toolbar -->
    <v-card class="mx-4 mt-2 mb-4 pa-4 rounded-xl shadow-premium" elevation="2">
      <div class="d-flex align-center ga-3 mb-3">
        <v-icon icon="mdi-sitemap" color="primary" size="x-large"></v-icon>
        <h1 class="text-headline-large font-weight-bold">Matriz Curricular</h1>
      </div>
      <v-divider class="mb-4"></v-divider>

      <v-row align="center" class="mb-2" no-gutters>
        <!-- Legenda -->
        <v-col cols="12" md="5" class="d-flex flex-wrap align-center justify-start ga-4 mb-2 mb-md-0">
          <div class="d-flex align-center mr-4">
            <span class="legend-color legend-completed mr-2"></span>
            <span class="text-body-small font-weight-medium">Concluída</span>
          </div>
          <div class="d-flex align-center mr-4">
            <span class="legend-color legend-available mr-2"></span>
            <span class="text-body-small font-weight-medium">Disponível</span>
          </div>
          <div class="d-flex align-center mr-4">
            <span class="legend-color legend-blocked mr-2"></span>
            <span class="text-body-small font-weight-medium">Bloqueada</span>
          </div>
          <div v-if="hasWaived" class="d-flex align-center mr-4">
            <span class="legend-color legend-waived mr-2"></span>
            <span class="text-body-small font-weight-medium">Dispensada pelo semestre de ingresso</span>
          </div>
        </v-col>

        <!-- Ações do Aluno e Edição -->
        <v-col cols="12" md="7" class="d-flex justify-md-end justify-start align-center ga-2 flex-wrap">
          <input
            type="file"
            ref="pdfInputRef"
            accept=".pdf,.html,.htm"
            class="d-none"
            @change="handlePdfUpload"
          />
          <v-btn
            v-if="!isEditMode"
            color="primary"
            variant="flat"
            prepend-icon="mdi-file-document-outline"
            class="rounded-lg font-weight-medium text-none"
            :size="mobile ? 'small' : 'default'"
            @click="triggerPdfUpload"
            :loading="uploadingPdf"
          >
            {{ mobile ? 'Carregar Histórico' : 'Carregar Histórico (PDF / HTML)' }}
          </v-btn>
          <v-btn
            v-if="!isEditMode"
            color="primary"
            variant="tonal"
            prepend-icon="mdi-pencil"
            class="rounded-lg font-weight-medium text-none"
            :size="mobile ? 'small' : 'default'"
            @click="startEditing"
          >
            Editar
          </v-btn>
          <v-btn
            v-if="!isEditMode"
            color="primary"
            variant="tonal"
            prepend-icon="mdi-calendar-check"
            class="rounded-lg font-weight-medium text-none"
            :size="mobile ? 'small' : 'default'"
            @click="emit('change-page', 'generate_schedules')"
          >
            {{ mobile ? 'Gerar Grade' : 'Selecionar disciplinas para o próximo semestre' }}
          </v-btn>
          <template v-else>
            <v-btn
              color="success"
              variant="flat"
              prepend-icon="mdi-check"
              class="rounded-lg font-weight-medium mr-1"
              :size="mobile ? 'small' : 'default'"
              @click="saveCompletions"
            >
              Salvar
            </v-btn>
            <v-btn
              variant="outlined"
              prepend-icon="mdi-close"
              class="rounded-lg font-weight-medium"
              :size="mobile ? 'small' : 'default'"
              @click="cancelEditing"
            >
              Cancelar
            </v-btn>
          </template>
        </v-col>
      </v-row>

      <!-- Linha Inferior: Controles de Visualização (a mais próxima do gráfico) -->
      <v-divider class="my-2"></v-divider>
      <v-row align="center" no-gutters>
        <v-col cols="12" class="d-flex justify-end align-center ga-2 flex-wrap">
          <v-text-field
            v-model="searchQuery"
            placeholder="Buscar disciplina pelo nome ou código..."
            aria-label="Buscar disciplina"
            prepend-inner-icon="mdi-magnify"
            variant="outlined"
            density="compact"
            clearable
            hide-details
            style="min-width: 220px; max-width: 420px"
            class="mr-auto"
          ></v-text-field>
          <v-btn-group variant="outlined" density="compact" color="primary" class="rounded-lg mr-2">
            <v-btn
              :variant="canvasViewMode === 'canvas' ? 'flat' : 'outlined'"
              prepend-icon="mdi-image-filter-center-focus"
              class="text-none font-weight-bold text-body-small"
              @click="canvasViewMode = 'canvas'"
            >
              Grade 2D
            </v-btn>
            <v-btn
              :variant="canvasViewMode === 'list' ? 'flat' : 'outlined'"
              prepend-icon="mdi-view-list"
              class="text-none font-weight-bold text-body-small"
              @click="canvasViewMode = 'list'"
            >
              Lista por Semestre
            </v-btn>
          </v-btn-group>

          <v-btn-group v-if="canvasViewMode === 'canvas'" variant="outlined" density="compact" class="rounded-lg mr-2">
            <v-btn icon="mdi-plus" @click="zoomAtCenter(1.2)" title="Aumentar Zoom"></v-btn>
            <v-btn icon="mdi-minus" @click="zoomAtCenter(1 / 1.2)" title="Diminuir Zoom"></v-btn>
          </v-btn-group>
          <v-btn
            v-if="canvasViewMode === 'canvas'"
            color="secondary"
            variant="outlined"
            prepend-icon="mdi-fit-to-page-outline"
            class="rounded-lg font-weight-medium"
            title="Mostrar a matriz inteira"
            @click="handleFitView"
          >
            Ver tudo
          </v-btn>
        </v-col>
      </v-row>
    </v-card>

    <!-- Main Viewport Container -->
    <v-row class="flex-grow-1 mx-4 mb-4 fill-height relative" no-gutters>
      <!-- Loading Overlay -->
      <v-overlay
        :model-value="loading"
        class="align-center justify-center rounded-xl"
        contained
        persistent
      >
        <v-progress-circular color="primary" indeterminate size="64"></v-progress-circular>
      </v-overlay>

      <v-col cols="12" class="fill-height">
        <!-- Modo Lista por Semestre (Otimizado para Mobile e Acessibilidade) -->
        <v-card v-if="canvasViewMode === 'list'" class="fill-height rounded-xl overflow-y-auto pa-4 pa-md-6 d-flex flex-column" elevation="2">
          <!-- Banner se estiver em modo edição -->
          <v-alert
            v-if="isEditMode"
            type="warning"
            variant="tonal"
            border="start"
            class="mb-4 font-weight-medium"
          >
            <strong>Modo Edição Ativo:</strong> Clique em qualquer disciplina abaixo para marcar ou desmarcar como concluída. Depois clique em <strong>Salvar</strong> no topo!
          </v-alert>
          <v-alert
            v-else
            type="info"
            variant="tonal"
            border="start"
            class="mb-4 text-body-small"
          >
            Navegue pelos semestres abaixo. Clique em uma disciplina para ver seus pré-requisitos e detalhes. Clique em <strong>Editar</strong> no topo para marcar disciplinas como concluídas.
          </v-alert>

          <v-tabs v-if="!searchText" v-model="selectedSemesterTab" color="primary" density="compact" show-arrows class="mb-4 border-b">
            <v-tab v-for="s in maxSemester" :key="String(s)" :value="String(s)" class="font-weight-bold text-none">
              {{ s }}º Semestre
              <v-chip size="x-small" color="primary" class="ml-1 font-weight-bold">
                {{ subjectsBySemester[s]?.length || 0 }}
              </v-chip>
            </v-tab>
          </v-tabs>

          <div v-if="listedSubjects.length > 0" class="d-flex flex-column ga-3">
            <v-card
              v-for="item in listedSubjects"
              :key="item.id || item.code"
              variant="outlined"
              class="pa-4 rounded-xl d-flex flex-column ga-2 transition-swing cursor-pointer"
              :class="[
                isEditMode && tempCompletedSubjectIds.includes(item.code) ? 'border-success bg-emerald' : '',
                !isEditMode && selectedSubjectId === item.code ? 'border-primary bg-surface-light' : ''
              ]"
              @click="isEditMode ? toggleSubjectCompletion(item) : selectSubject(item.id)"
            >
              <div class="d-flex justify-space-between align-center flex-wrap ga-2">
                <div class="d-flex align-center ga-2">
                  <v-chip size="small" :color="getStatusConfig(getSubjectStatus(item)).color" variant="flat" class="font-weight-bold">
                    <v-icon :icon="getStatusConfig(getSubjectStatus(item)).icon" start size="14"></v-icon>
                    {{ getStatusConfig(getSubjectStatus(item)).badge }}
                  </v-chip>
                  <span class="font-weight-bold text-title-medium text-primary">
                    {{ item.code }}
                    <v-icon
                      v-if="dataService.getCourseObservation(item.code || item.id)"
                      size="16"
                      color="warning"
                      class="ml-1"
                      @click.stop
                    >
                      mdi-information-outline
                      <v-tooltip activator="parent" location="top" max-width="450">
                        <div class="text-body-small font-weight-regular" style="white-space: pre-line;">
                          <strong>Observações:</strong><br>{{ dataService.getCourseObservation(item.code || item.id) }}
                        </div>
                      </v-tooltip>
                    </v-icon>
                  </span>
                </div>
                <v-chip size="small" variant="tonal" color="secondary" class="font-weight-bold">
                  {{ item.credits || 4 }} créditos{{ item.credits ? '' : ' (estimado)' }}
                </v-chip>
              </div>

              <div class="font-weight-bold text-title-large">{{ item.name }}</div>
              <div v-if="searchText" class="text-body-small text-medium-emphasis">{{ item.semester }}º semestre</div>

              <div v-if="dataService.getCourseObservation(item.code || item.id)" class="text-body-small text-warning d-flex align-start ga-1 mt-1 font-weight-medium" style="white-space: pre-line;">
                <v-icon size="16" color="warning" class="mr-1 mt-1">mdi-information-outline</v-icon>
                <span><strong>Observações:</strong><br>{{ dataService.getCourseObservation(item.code || item.id) }}</span>
              </div>

              <div v-if="item.prerequisites && item.prerequisites.length > 0" class="text-body-small text-medium-emphasis d-flex align-center flex-wrap ga-1 mt-1">
                <v-icon size="14" class="mr-1">mdi-link</v-icon>
                <strong>Pré-requisitos:</strong>
                <v-chip v-for="req in item.prerequisites" :key="req" size="x-small" variant="outlined" class="font-weight-medium">
                  {{ req }}
                </v-chip>
              </div>

              <div v-if="item.min_credits_required || item.min_elective_credits_required" class="text-body-small d-flex flex-column ga-1 mt-1">
                <div v-if="item.min_credits_required" :class="currentMandatoryCredits >= item.min_credits_required ? 'text-success' : 'text-error'">
                  <v-icon size="14" class="mr-1">mdi-counter</v-icon>
                  Exige {{ item.min_credits_required }} créditos obrigatórios cursados (você tem {{ currentMandatoryCredits }})
                </div>
                <div v-if="item.min_elective_credits_required" :class="currentElectiveCreditsTotal >= item.min_elective_credits_required ? 'text-success' : 'text-error'">
                  <v-icon size="14" class="mr-1">mdi-counter</v-icon>
                  Exige {{ item.min_elective_credits_required }} créditos eletivos cursados (você tem {{ currentElectiveCreditsTotal }})
                </div>
              </div>

              <!-- Indicador visual de clique no Modo Edição -->
              <div v-if="isEditMode" class="d-flex align-center justify-end mt-2">
                <v-btn
                  size="small"
                  :color="tempCompletedSubjectIds.includes(item.code) ? 'error' : 'success'"
                  variant="tonal"
                  class="font-weight-bold text-none"
                  :prepend-icon="tempCompletedSubjectIds.includes(item.code) ? 'mdi-close' : 'mdi-check'"
                >
                  {{ tempCompletedSubjectIds.includes(item.code) ? 'Desmarcar Conclusão' : 'Marcar como Concluída' }}
                </v-btn>
              </div>
            </v-card>
          </div>
          <div v-else class="text-center pa-8 border rounded-xl bg-surface-light text-medium-emphasis">
            <v-icon icon="mdi-school-outline" size="40" class="mb-2"></v-icon>
            <div class="font-weight-bold text-body-large">
              {{ searchText ? `Nenhuma disciplina encontrada para "${searchText}".` : `Nenhuma disciplina cadastrada para o ${selectedSemesterTab}º semestre.` }}
            </div>
          </div>
        </v-card>

        <!-- Viewport 2D (Grade Canvas Original) -->
        <v-card v-else class="canvas-viewport fill-height rounded-xl overflow-hidden d-flex" elevation="2">
          
          <!-- Viewport (Área visível) -->
          <div 
            ref="viewportRef"
            class="viewport-container flex-grow-1 relative"
            @mousedown="onMouseDown"
            @mousemove="onMouseMove"
            @mouseup="onMouseUp"
            @mouseleave="onMouseUp"
            @touchstart="onTouchStart"
            @touchmove="onTouchMove"
            @touchend="onTouchEnd"
            @wheel="onWheel"
            @click="clearSelection"
          >
            <!-- Dica flutuante -->
            <div 
              v-if="!isEditMode" 
              class="floating-tip px-3 py-1.5 rounded-lg text-body-small font-weight-medium shadow-premium"
            >
              <v-icon size="14" class="mr-1">mdi-gesture-tap</v-icon>
              Dica: Clique em uma disciplina para ver conexões. Arraste para mover, scroll para Zoom.
            </div>

            <!-- Active Edit Mode Banner -->
            <div 
              v-else 
              class="floating-edit-banner px-4 py-2 rounded-lg text-body-small font-weight-bold shadow-premium bg-warning-suttle border-warning"
            >
              <v-icon size="16" color="warning" class="mr-2 animate-pulse">mdi-pencil-circle</v-icon>
              Modo Edição Ativo: Clique nas disciplinas para marcar/desmarcar como concluídas. Não esqueça de Salvar!
            </div>


            <!-- Canvas (Infinite Surface with Transform) -->
            <div 
              class="canvas-background"
              :style="{
                width: `${canvasWidth}px`,
                height: `${canvasHeight}px`,
                transform: `translate(${panX}px, ${panY}px) scale(${zoom})`
              }"
            >
              <!-- Background Dotted Grid -->
              <div class="canvas-grid"></div>

              <!-- Connections Layer (SVG) -->
              <svg class="svg-connections-layer" :width="canvasWidth" :height="canvasHeight">
                <defs>
                  <!-- Seta direcional padrão -->
                  <marker
                    id="arrow-default"
                    viewBox="0 0 10 10"
                    refX="6"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#9E9E9E" />
                  </marker>
                  <!-- Seta direcional destacada (Active) -->
                  <marker
                    id="arrow-active"
                    viewBox="0 0 10 10"
                    refX="6"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="rgb(var(--v-theme-primary))" />
                  </marker>
                </defs>

                <!-- Linhas base de pré-requisitos (sempre visíveis) -->
                <path
                  v-for="conn in connections"
                  :key="`bg-${conn.id}`"
                  :d="conn.path"
                  fill="none"
                  stroke="#9E9E9E"
                  stroke-width="1.5"
                  :opacity="selectedSubjectId || searchText ? 0.12 : 0.45"
                  marker-end="url(#arrow-default)"
                  class="base-path"
                />

                <!-- Linhas ativas (Destaques ao selecionar) -->
                <path
                  v-for="conn in activeConnectionPaths"
                  :key="`fg-${conn.id}`"
                  :d="conn.path"
                  fill="none"
                  stroke="rgb(var(--v-theme-primary))"
                  stroke-width="3"
                  class="active-path"
                  marker-end="url(#arrow-active)"
                />
              </svg>

              <!-- Semester Column Headers -->
              <div
                v-for="s in maxSemester"
                :key="`head-${s}`"
                class="semester-header text-uppercase font-weight-bold text-primary"
                :style="{
                  left: `${(s - 1) * columnStride + marginX}px`,
                  top: `${marginY - 50}px`,
                  width: `${columnWidth}px`
                }"
              >
                {{ s }}º Semestre
              </div>

              <!-- Subject Cards (Grid Nodes) -->
              <div
                v-for="s in subjectsWithCoords"
                :key="s.id"
                class="subject-card-wrapper"
                :class="{
                  'is-dimmed': s.isDimmed,
                  'is-highlighted': s.isHighlighted || selectedSubjectId === s.id
                }"
                :style="{
                  left: `${s.x}px`,
                  top: `${s.y}px`,
                  width: `${cardWidth}px`,
                  height: `${cardHeight}px`
                }"
                @click.stop="isEditMode ? toggleSubjectCompletion(s) : selectSubject(s.id)"
              >
                <!-- Vuetify Card -->
                <v-card
                  variant="outlined"
                  class="subject-inner-card d-flex flex-column justify-space-between text-left fill-height"
                  :class="[
                    (s.statusConfig || getStatusConfig(s.status)).borderClass, 
                    (s.statusConfig || getStatusConfig(s.status)).bg,
                    selectedSubjectId === s.id ? 'active-border' : ''
                  ]"
                  :style="{
                    borderColor: selectedSubjectId === s.id ? 'rgb(var(--v-theme-primary))' : (s.statusConfig || getStatusConfig(s.status)).border,
                    borderWidth: selectedSubjectId === s.id ? '3px' : '2px'
                  }"
                  elevation="0"
                >
                  <div class="px-3 pt-2 d-flex justify-space-between align-center">
                    <span class="text-body-small font-weight-bold text-mono subject-code">
                      {{ s.code }}
                      <v-icon
                        v-if="dataService.getCourseObservation(s.code || s.id)"
                        size="14"
                        color="warning"
                        class="ml-1"
                      >
                        mdi-information-outline
                      </v-icon>
                    </span>
                    <v-chip
                      size="x-small"
                      variant="flat"
                      :color="(s.statusConfig || getStatusConfig(s.status)).color"
                      class="font-weight-bold"
                    >
                      {{ (s.statusConfig || getStatusConfig(s.status)).badge }}
                    </v-chip>
                  </div>

                  <div class="px-3 py-1 flex-grow-1 d-flex align-center">
                    <span class="text-body-medium font-weight-medium line-clamp-2 leading-tight w-100 subject-title">
                      {{ s.name }}
                    </span>
                  </div>

                  <div class="px-3 pb-2 d-flex justify-space-between align-center border-top-thin">
                    <div class="d-flex align-center">
                      <v-icon size="14" class="mr-1 text-medium-emphasis subject-workload-icon">mdi-clock-outline</v-icon>
                      <span class="text-body-small text-medium-emphasis subject-workload">{{ getWorkload(s) }}</span>
                    </div>
                    <div class="d-flex align-center">
                      <v-icon size="14" :color="(s.statusConfig || getStatusConfig(s.status)).color" class="mr-1">
                        {{ (s.statusConfig || getStatusConfig(s.status)).icon }}
                      </v-icon>
                      <span class="text-body-small font-weight-bold subject-semester">{{ s.semester }}º Sem.</span>
                    </div>
                  </div>
                </v-card>

                <!-- Tooltip Interativa -->
                <v-tooltip
                  activator="parent"
                  location="top"
                  open-delay="200"
                  max-width="320"
                  :theme="theme.global.name.value"
                >
                  <div class="pa-2">
                    <div class="text-title-small font-weight-bold border-bottom pb-1 mb-1">
                      {{ s.name }}
                    </div>
                    <div class="text-body-small mb-1">
                      <strong>Código:</strong> {{ s.code }}
                    </div>
                    <div class="text-body-small mb-1">
                      <strong>Semestre Recomendado:</strong> {{ s.semester }}º
                    </div>
                    <div class="text-body-small mb-1">
                      <strong>Créditos:</strong> {{ s.credits || 4 }}{{ s.credits ? '' : ' (estimado)' }}
                    </div>
                    <div class="text-body-small mb-1">
                      <strong>Carga Horária:</strong> {{ getWorkload(s) }}
                    </div>
                    <div v-if="getCourseCampus(s.code)" class="text-body-small mb-1">
                      <strong>Câmpus:</strong> {{ getCourseCampus(s.code) }}
                    </div>
                    <div class="text-body-small">
                      <strong>Situação:</strong>
                      <span :class="`text-${getStatusConfig(s.status).color} font-weight-bold`">&nbsp;{{ getStatusConfig(s.status).badge }}</span>
                    </div>

                    <div v-if="dataService.getCourseObservation(s.code || s.id)" class="text-body-small mt-2 pt-1 border-top-thin text-warning font-weight-medium" style="white-space: pre-line;">
                      <strong>Observações:</strong><br>{{ dataService.getCourseObservation(s.code || s.id) }}
                    </div>

                    <div v-if="s.prerequisites && s.prerequisites.length" class="mt-2 pt-1 border-top-thin">
                      <div class="text-body-small font-weight-bold mb-1">Pré-requisitos:</div>
                      <ul class="pl-4 text-body-small">
                        <li v-for="prereq in s.prerequisites" :key="prereq">
                          {{ prereq }}
                        </li>
                      </ul>
                    </div>

                    <div v-if="s.min_credits_required || s.min_elective_credits_required" class="mt-2 pt-1 border-top-thin">
                      <div class="text-body-small font-weight-bold mb-1">Limiar de créditos:</div>
                      <ul class="pl-4 text-body-small">
                        <li v-if="s.min_credits_required" :class="currentMandatoryCredits >= s.min_credits_required ? 'text-success' : 'text-error'">
                          {{ s.min_credits_required }} créditos obrigatórios cursados (você tem {{ currentMandatoryCredits }})
                        </li>
                        <li v-if="s.min_elective_credits_required" :class="currentElectiveCreditsTotal >= s.min_elective_credits_required ? 'text-success' : 'text-error'">
                          {{ s.min_elective_credits_required }} créditos eletivos cursados (você tem {{ currentElectiveCreditsTotal }})
                        </li>
                      </ul>
                    </div>
                  </div>
                </v-tooltip>
              </div>

            </div>

            <!-- MINI MAP CUSTOMIZADO (SVG Reativo) -->
            <div class="minimap-container shadow-premium d-none d-sm-block">
              <svg :width="180" :height="110" :viewBox="`0 0 ${canvasWidth} ${canvasHeight}`">
                <!-- Mini Rows (Displayed only under selection) -->
                <path
                  v-for="conn in activeConnectionPaths"
                  :key="`mini-${conn.id}`"
                  :d="conn.path"
                  fill="none"
                  stroke="rgb(var(--v-theme-primary))"
                  stroke-width="15"
                  opacity="1.0"
                />

                <!-- Mini Cards -->
                <rect
                  v-for="s in subjectsWithCoords"
                  :key="`mini-${s.id}`"
                  :x="s.x"
                  :y="s.y"
                  :width="cardWidth"
                  :height="cardHeight"
                  rx="20"
                  ry="20"
                  :fill="`rgb(var(--v-theme-${getStatusConfig(s.status).color}))`"
                  :opacity="s.isDimmed ? 0.3 : 0.8"
                  :stroke="selectedSubjectId === s.id ? 'rgb(var(--v-theme-primary))' : 'none'"
                  :stroke-width="selectedSubjectId === s.id ? 20 : 0"
                />

                <!-- Visible Viewport Border -->
                <rect
                  :x="miniViewportRect.x"
                  :y="miniViewportRect.y"
                  :width="miniViewportRect.w"
                  :height="miniViewportRect.h"
                  fill="rgba(var(--v-theme-primary), 0.08)"
                  stroke="rgb(var(--v-theme-primary))"
                  stroke-width="12"
                  rx="10"
                  ry="10"
                />
              </svg>
            </div>

          </div>
        </v-card>
      </v-col>
    </v-row>
    <!-- Resultado da importação do histórico -->
    <v-dialog :model-value="Boolean(importResult)" max-width="560" persistent scrollable>
      <v-card v-if="importResult" class="rounded-xl">
        <v-card-title class="text-title-large font-weight-bold pa-5 pb-2">Histórico importado</v-card-title>
        <v-card-text class="px-5">
          <p class="text-body-medium mb-3">
            <strong>{{ importResult.added.length }}</strong> disciplina(s) nova(s) marcada(s) como concluída(s).
            {{ importResult.alreadyMarked }} já estava(m) marcada(s). Nada do que você tinha marcado foi apagado.
          </p>
          <ul v-if="importResult.added.length" class="text-body-medium pl-5 mb-4">
            <li v-for="course in importResult.added" :key="course.code">{{ course.code }} - {{ course.name }}</li>
          </ul>
          <v-alert v-if="importResult.unrecognized.length" type="warning" variant="tonal" class="rounded-lg">
            <div class="font-weight-bold mb-1">{{ importResult.unrecognized.length }} aprovada(s) que o app não conhece</div>
            <div class="text-body-medium mb-3">{{ importResult.unrecognized.join(', ') }}</div>
            <div class="text-body-medium mb-3">
              Se alguma conta como eletiva, informe o total de créditos delas. Códigos antigos de obrigatórias não entram aqui: marque a disciplina atual na matriz.
            </div>
            <v-text-field
              v-model.number="importExtraCredits"
              type="number"
              min="0"
              label="Créditos eletivos dessas disciplinas"
              variant="outlined"
              density="compact"
              hide-details
              style="max-width: 300px"
            ></v-text-field>
          </v-alert>
        </v-card-text>
        <v-card-actions class="pa-5 pt-2">
          <v-btn variant="text" prepend-icon="mdi-undo" @click="undoImport">Desfazer importação</v-btn>
          <v-spacer></v-spacer>
          <v-btn color="primary" variant="flat" class="font-weight-bold rounded-lg" @click="confirmImport">Concluir</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Modal de Instruções para Importação do PDF / HTML -->
    <v-dialog v-model="showPdfModal" max-width="620">
      <v-card class="rounded-xl pa-6" elevation="10">
        <div class="d-flex align-center justify-space-between mb-4">
          <div class="d-flex align-center ga-3">
            <v-avatar color="primary" size="44">
              <v-icon color="white">mdi-file-document-outline</v-icon>
            </v-avatar>
            <div>
              <h3 class="text-title-large font-weight-bold mb-0">Importar Histórico do Curso</h3>
              <p class="text-body-small text-medium-emphasis mb-0">Leitura automática de arquivo PDF ou HTML do Portal</p>
            </div>
          </div>
          <v-btn icon="mdi-close" aria-label="Fechar" variant="text" size="small" @click="showPdfModal = false" />
        </div>

        <v-card variant="tonal" color="primary" class="pa-4 rounded-xl mb-4">
          <div class="text-body-small font-weight-bold mb-1">QUAL ARQUIVO VOCÊ DEVE CARREGAR:</div>
          <p class="text-body-medium mb-2">
            Acesse o Portal de Serviços da UFRGS e vá na opção <strong>"Histórico do Curso"</strong>:
          </p>
          <div class="text-body-small bg-surface pa-2 rounded mb-3 border font-weight-medium">
            <v-icon size="small" color="primary" class="mr-1">mdi-navigation</v-icon>
            Informações do aluno → Histórico do Curso
          </div>
          <div class="text-body-small font-weight-bold mb-1">Você pode escolher qualquer uma de 2 opções:</div>
          <ul class="text-body-small pl-4 mb-1">
            <li class="mb-1"><strong>Opção 1 (HTML - Recomendado):</strong> Na página aberta do Histórico do Curso, pressione <kbd>Ctrl + S</kbd> (ou <kbd>Cmd + S</kbd> no Mac) no seu navegador e salve no formato <em>"Página da Web, apenas HTML"</em> (ou <em>"Página da Web simples"</em>).</li>
            <li><strong>Opção 2 (PDF):</strong> Clique em Imprimir e salve como PDF. <em>Atenção: certifique-se de que o PDF gerado possui texto selecionável (PDFs salvos como imagem/digitalizados não funcionam)</em>.</li>
          </ul>
        </v-card>

        <v-alert type="info" variant="tonal" icon="mdi-shield-check-outline" class="mb-6 rounded-xl text-body-small">
          <strong>Regras de Validação:</strong> O sistema considerará como concluídas as disciplinas com situação <em>"Aprovado"</em>, <em>"Liberação com crédito"</em> ou <em>"Liberação sem crédito"</em>. Disciplinas matriculadas, trancadas ou reprovadas serão ignoradas.
        </v-alert>

        <v-btn
          color="primary"
          variant="flat"
          size="large"
          rounded="xl"
          prepend-icon="mdi-upload"
          block
          @click="pdfInputRef.click(); showPdfModal = false"
        >
          Selecionar Arquivo (.html ou .pdf)
        </v-btn>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<style scoped>
.fill-height {
  height: 100% !important;
}

.relative {
  position: relative;
}

.shadow-premium {
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05) !important;
}

/* Viewport and Canvas Styles */
.canvas-viewport {
  border: 1px solid rgba(var(--v-border-color), 0.1);
  height: 650px !important;
  min-height: 500px;
}

.viewport-container {
  width: 100%;
  height: 100%;
  background-color: rgb(var(--v-theme-background));
  overflow: hidden;
  cursor: grab;
}

.canvas-background {
  position: absolute;
  transform-origin: 0 0;
  will-change: transform;
  contain: layout style;
}

/* Dotted Grid in CSS */
.canvas-grid {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-image: radial-gradient(rgba(var(--v-border-color), 0.15) 1.5px, transparent 1.5px);
  background-size: 24px 24px;
  pointer-events: none;
}

.svg-connections-layer {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  z-index: 1;
}

/* Estilo dos cabeçalhos dos semestres */
.semester-header {
  position: absolute;
  text-align: center;
  font-size: 1.1rem;
  letter-spacing: 1px;
  border-bottom: 2px solid rgba(var(--v-theme-primary), 0.2);
  padding-bottom: 8px;
  pointer-events: none;
  color: rgb(var(--v-theme-primary)) !important;
}

/* Posicionamento Absoluto dos Cards */
.subject-card-wrapper {
  position: absolute;
  z-index: 2;
  will-change: transform, opacity;
  transition: opacity 0.3s ease, transform 0.2s ease, filter 0.3s ease;
}

.subject-card-wrapper:hover {
  transform: scale(1.03);
  z-index: 10 !important;
}

.subject-inner-card {
  border-radius: 12px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  color: rgb(var(--v-theme-on-surface)) !important;
  border-width: 2px !important;
  transition: all 0.25s ease;
  overflow: hidden;
}

/* Status and Highlight Modifiers */
.is-dimmed {
  opacity: 0.35;
  filter: grayscale(40%) blur(0.2px);
}

.is-highlighted {
  transform: scale(1.02);
  z-index: 8 !important;
}

/* Subtle Background Modifiers */
.bg-emerald {
  background: linear-gradient(135deg, rgba(var(--v-theme-success), 0.05) 0%, rgba(var(--v-theme-success), 0.02) 100%) !important;
}
.bg-available {
  background: linear-gradient(135deg, rgba(var(--v-theme-info), 0.05) 0%, rgba(var(--v-theme-info), 0.02) 100%) !important;
}
.bg-waived {
  background: linear-gradient(135deg, rgba(var(--v-theme-course8), 0.08) 0%, rgba(var(--v-theme-course8), 0.03) 100%) !important;
}
/* Glow effect for active elements */
.active-border {
  box-shadow: 0 0 12px rgba(var(--v-theme-primary), 0.4) !important;
}

.is-highlighted .subject-inner-card {
  box-shadow: 0 4px 15px rgba(var(--v-theme-primary), 0.1) !important;
}

.base-path {
  transition: opacity 0.3s ease;
}

/* Active Arrow with Dashed Animation */
.active-path {
  stroke-dasharray: 8;
  animation: dash 20s linear infinite;
  filter: drop-shadow(0px 0px 3px rgba(var(--v-theme-primary), 0.5));
}

@keyframes dash {
  to {
    stroke-dashoffset: -1000;
  }
}

/* Legend elements */
.legend-color {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 4px;
}

.legend-completed {
  background-color: rgb(var(--v-theme-success));
  box-shadow: 0 0 5px rgba(var(--v-theme-success), 0.4);
}

.legend-available {
  background-color: rgb(var(--v-theme-info));
  box-shadow: 0 0 5px rgba(var(--v-theme-info), 0.4);
}

.legend-blocked {
  background-color: rgb(var(--v-theme-error));
  box-shadow: 0 0 5px rgba(var(--v-theme-error), 0.4);
}

.legend-waived {
  background-color: rgb(var(--v-theme-course8));
}

/* Tipografia Monospace e Limitadores */
.text-mono {
  font-family: 'Courier New', Courier, monospace;
}

.line-clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
}

.leading-tight {
  line-height: 1.25;
}

.border-top-thin {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

/* Dica flutuante */
.floating-tip {
  position: absolute;
  top: 16px;
  left: 16px;
  background-color: rgba(var(--v-theme-surface), 0.85);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(var(--v-border-color), 0.15);
  z-index: 5;
  pointer-events: none;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.border-bottom {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.15);
}

/* MiniMap */
.minimap-container {
  position: absolute;
  bottom: 16px;
  right: 16px;
  width: 180px;
  height: 110px;
  background-color: rgba(var(--v-theme-surface), 0.85) !important;
  backdrop-filter: blur(10px);
  border: 1px solid rgba(var(--v-border-color), 0.15);
  border-radius: 12px;
  z-index: 10;
  overflow: hidden;
  pointer-events: none;
}
/* Edit Mode Banner */
.floating-edit-banner {
  position: absolute;
  top: 16px;
  left: 16px;
  background-color: rgba(var(--v-theme-surface), 0.95);
  backdrop-filter: blur(10px);
  border: 2px solid rgb(var(--v-theme-warning));
  z-index: 5;
  color: rgb(var(--v-theme-on-surface));
  display: flex;
  align-items: center;
}

.bg-warning-suttle {
  background: linear-gradient(135deg, rgba(var(--v-theme-warning), 0.1) 0%, rgba(var(--v-theme-warning), 0.05) 100%) !important;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.animate-pulse {
  animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}
</style>


<style>
/* Theme-specific font colors for subjects */
.v-theme--dark .subject-inner-card .subject-code,
.v-theme--dark .subject-inner-card .subject-title,
.v-theme--dark .subject-inner-card .subject-semester {
  color: #ffffff !important;
}

.v-theme--dark .subject-inner-card .subject-workload,
.v-theme--dark .subject-inner-card .subject-workload-icon {
  color: rgba(255, 255, 255, 0.7) !important;
}

.v-theme--light .subject-inner-card .subject-code,
.v-theme--light .subject-inner-card .subject-title,
.v-theme--light .subject-inner-card .subject-semester {
  color: #000000 !important;
}

.v-theme--light .subject-inner-card .subject-workload,
.v-theme--light .subject-inner-card .subject-workload-icon {
  color: rgba(0, 0, 0, 0.6) !important;
}
</style>

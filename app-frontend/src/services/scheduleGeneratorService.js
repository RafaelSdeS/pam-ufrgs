import { fuzzyMatchName, normalizeText } from '../utils/searchUtils'
import { getCampusFromRoom } from '../data/courseCampus'
import { normalizeDay, timeToMinutes } from '../utils/schedule'

// Horários da turma já convertidos, para a busca não refazer a conta a cada combinação.
function precomputeSlots(turma) {
  turma._precomputed_slots ??= (turma.schedules || []).map(s => ({
    dayNorm: normalizeDay(s.day_of_week),
    start: timeToMinutes(s.start_time),
    end: timeToMinutes(s.end_time),
    campus: getCampusFromRoom(s.room)
  }))
}

function fastSectionsConflict(secA, secB) {
  return secA._precomputed_slots.some(a => secB._precomputed_slots.some(b =>
    a.dayNorm === b.dayNorm && a.start < b.end && b.start < a.end))
}

// Todos os subconjuntos de `size` elementos, um por vez: quem usa pode parar no meio.
function* combinations(list, size, from = 0) {
  if (size === 0) yield []
  else for (let i = from; i <= list.length - size; i++) {
    for (const rest of combinations(list, size - 1, i + 1)) yield [list[i], ...rest]
  }
}

export const scheduleGeneratorService = {
  schedulesConflict(schedA, schedB) {
    if (normalizeDay(schedA.day_of_week) !== normalizeDay(schedB.day_of_week)) return false
    const startA = timeToMinutes(schedA.start_time)
    const endA = timeToMinutes(schedA.end_time)
    const startB = timeToMinutes(schedB.start_time)
    const endB = timeToMinutes(schedB.end_time)
    return startA < endB && startB < endA
  },

  sectionsConflict(sectionA, sectionB) {
    for (const sA of sectionA.schedules || []) {
      for (const sB of sectionB.schedules || []) {
        if (this.schedulesConflict(sA, sB)) return true
      }
    }
    return false
  },

  sectionViolatesHardBlock(section, hardBlocks) {
    for (const s of section.schedules || []) {
      const startS = timeToMinutes(s.start_time)
      const endS = timeToMinutes(s.end_time)
      const sDay = normalizeDay(s.day_of_week)
      for (const hb of hardBlocks) {
        const hbDay = normalizeDay(hb.day_of_week || hb.dia)
        if (hbDay && sDay && hbDay === sDay) {
          const startHb = timeToMinutes(hb.start_time || hb.horario_inicio)
          const endHb = timeToMinutes(hb.end_time || hb.horario_fim)
          if (startS < endHb && startHb < endS) return true
        }
      }
    }
    return false
  },

  // Pontos da turma pelas preferências de professor da disciplina: 1ª opção vale 3, 2ª vale 2,
  // 3ª vale 1. professor_name pode juntar vários nomes ("A e B"), e a tela oferece esse texto
  // inteiro como opção - por isso ele só casa por igualdade; nome parcial casa por ministrante.
  professorPreferenceScore(section, professorPrefs) {
    const names = section.ministrantes?.length ? section.ministrantes : [section.professor_name]
    const points = professorPrefs
      .filter(p => p.course_id === section.course_code && (
        normalizeText(section.professor_name) === normalizeText(p.preferred_professor) ||
        names.some(name => fuzzyMatchName(name, p.preferred_professor))
      ))
      .map(p => 4 - (p.preference_order || 1))
    return Math.max(0, ...points)
  },

  generateRankedSchedules({ selectedCourses = [], restrictions = [], turmas = [], limit = 20 }) {
    if (!selectedCourses.length) return []
    const normalizedCoursesMap = {}
    selectedCourses.forEach(item => {
      const c = item.course || item
      const code = c.code || c.id
      if (code && !normalizedCoursesMap[code]) {
        normalizedCoursesMap[code] = {
          code: code,
          name: c.name || code,
          ...c
        }
      }
    })
    const distinctCourses = Object.values(normalizedCoursesMap)
    if (!distinctCourses.length) return []

    const hardBlocks = restrictions.filter(r => r.restriction_type === 'hard_block')
    const preferredWindows = restrictions.filter(r => r.restriction_type === 'preferred_window')

    const professorPrefs = restrictions.filter(r => r.restriction_type === 'professor_preference')
    const professorScores = new Map()
    const sectionsByCourse = {}
    distinctCourses.forEach(c => {
      sectionsByCourse[c.code] = []
    })

    turmas.forEach(t => {
      if (sectionsByCourse[t.course_code]) {
        precomputeSlots(t)
        if (!this.sectionViolatesHardBlock(t, hardBlocks)) {
          sectionsByCourse[t.course_code].push(t)
          professorScores.set(t, this.professorPreferenceScore(t, professorPrefs))
        }
      }
    })
    // Turmas preferidas primeiro: a busca abaixo tem teto e pode parar antes de chegar nelas.
    Object.values(sectionsByCourse).forEach(sections => {
      sections.sort((a, b) => professorScores.get(b) - professorScores.get(a))
    })

    const validCourses = distinctCourses.filter(c => (sectionsByCourse[c.code] || []).length > 0)
    if (validCourses.length < distinctCourses.length) {
      return []
    }

    validCourses.sort((a, b) => (sectionsByCourse[a.code]?.length || 0) - (sectionsByCourse[b.code]?.length || 0))

    const validCombinations = []
    const startTime = performance.now()
    let evalCount = 0
    const MAX_EVALS = 300000
    const MAX_COMBINATIONS = limit * 20

    const backtrack = (courseIndex, currentSelection) => {
      if (evalCount++ > MAX_EVALS || validCombinations.length >= MAX_COMBINATIONS || (performance.now() - startTime > 1500)) {
        return
      }
      if (courseIndex === validCourses.length) {
        validCombinations.push([...currentSelection])
        return
      }

      const course = validCourses[courseIndex]
      const candidates = sectionsByCourse[course.code] || []

      for (const section of candidates) {
        let hasConflict = false
        for (const sel of currentSelection) {
          if (fastSectionsConflict(sel, section)) {
            hasConflict = true
            break
          }
        }
        if (!hasConflict) {
          currentSelection.push(section)
          backtrack(courseIndex + 1, currentSelection)
          currentSelection.pop()
        }
      }
    }

    backtrack(0, [])
    const scoredOptions = validCombinations.map(combo => {
      let score = 0
      let classCount = 0
      let preferredCount = 0

      // Track daily times for gap calculation
      const daySlots = {}

      combo.forEach(section => {
        score += professorScores.get(section)

        const slots = section._precomputed_slots || []
        slots.forEach(s => {
          if (!daySlots[s.dayNorm]) daySlots[s.dayNorm] = []
          daySlots[s.dayNorm].push({ start: s.start, end: s.end, campus: s.campus })

          classCount++
          if (preferredWindows.some(pw => {
            const day = normalizeDay(pw.day_of_week || pw.dia) // sem dia, vale para a semana toda
            return (!day || day === s.dayNorm) && s.start >= timeToMinutes(pw.start_time) && s.start < timeToMinutes(pw.end_time)
          })) preferredCount++
        })
      })

      // Até 2 pontos se todas as aulas caírem no turno preferido: menos que a 1ª opção de professor (3).
      if (classCount > 0) score += 2 * preferredCount / classCount

      const activeDays = Object.keys(daySlots).length
      let totalGapMinutes = 0
      let campusSwitches = 0

      Object.values(daySlots).forEach(slots => {
        slots.sort((a, b) => a.start - b.start)
        for (let i = 0; i < slots.length - 1; i++) {
          const gap = slots[i + 1].start - slots[i].end
          if (gap > 0) totalGapMinutes += gap
          if (slots[i].campus && slots[i + 1].campus && slots[i].campus !== slots[i + 1].campus) campusSwitches++
        }
      })

      score -= (Math.max(0, activeDays - 1) * 0.35)
      score -= (totalGapMinutes / 60) * 0.08
      score -= campusSwitches * 0.5

      return {
        score: parseFloat(score.toFixed(2)),
        selected_course_count: combo.length,
        active_days: activeDays,
        total_gap_minutes: totalGapMinutes,
        schedule: combo
      }
    })

    scoredOptions.sort((a, b) => b.score - a.score)
    return scoredOptions.slice(0, limit)
  },

  // Grades com todas as essenciais e o maior número possível de opcionais (`optional: true`).
  // Cada opção traz em `skipped` as opcionais que ficaram de fora.
  generateWithOptionals({ selectedCourses = [], limit = 20, budgetMs = 3000, ...rest }) {
    const essential = selectedCourses.filter(c => !c.optional)
    const optional = selectedCourses.filter(c => c.optional)
    const generate = (chosen, max = limit) => this
      .generateRankedSchedules({ ...rest, selectedCourses: [...essential, ...chosen], limit: max })
      .map(option => ({ ...option, skipped: optional.filter(c => !chosen.includes(c)) }))
    const fits = chosen => generate(chosen, 1).length > 0

    const start = performance.now()
    const generateAll = (list, size) => {
      const options = []
      for (const chosen of combinations(list, size)) {
        if (performance.now() - start > budgetMs) break
        options.push(...generate(chosen))
      }
      return options.sort((a, b) => b.score - a.score).slice(0, limit)
    }

    // Quem não cabe só com as essenciais não cabe em conjunto maior nenhum.
    const viable = optional.filter(c => fits([c]))
    // Encaixar uma por uma já dá um conjunto válido; daí só vale procurar conjuntos maiores. Se o
    // tempo acabar antes, fica esse.
    const greedy = viable.reduce((chosen, c) => fits([...chosen, c]) ? [...chosen, c] : chosen, [])
    for (let size = viable.length; size >= greedy.length; size--) {
      const options = generateAll(viable, size)
      if (options.length > 0) return options
    }
    return generate(greedy)
  },

  // Plano B de uma turma da grade: outras turmas da mesma disciplina que cabem no resto dela. Se
  // nenhuma couber, `rearranged` traz uma grade nova, com as mesmas disciplinas e sem aquela turma.
  findPlanB(items, item, turmas, restrictions = []) {
    const others = { schedules: items.filter(i => i.course_code !== item.course_code) }
    const available = turmas.filter(t => !(t.course_code === item.course_code && t.section_code === item.section_code))
    const hardBlocks = restrictions.filter(r => r.restriction_type === 'hard_block')
    const swaps = available.filter(t => t.course_code === item.course_code &&
      !this.sectionViolatesHardBlock(t, hardBlocks) && !this.sectionsConflict(t, others))
    if (swaps.length > 0) return { swaps, rearranged: null }

    const selectedCourses = [...new Set(items.map(i => i.course_code))].map(code => ({ code }))
    const [best] = this.generateRankedSchedules({ selectedCourses, turmas: available, restrictions, limit: 1 })
    return { swaps, rearranged: best?.schedule || null }
  },

  diagnoseConflicts(selectedCourses = [], turmas = [], restrictions = [], otherCurriculumCodes = new Set()) {
    if (!selectedCourses || selectedCourses.length === 0) {
      return { reasons: ['Nenhuma disciplina foi selecionada.'], unavailableReasons: [], conflictReasons: [], restrictedReasons: [] }
    }

    const hardBlocks = (restrictions || []).filter(r => r.restriction_type === 'hard_block' || !r.restriction_type)
    const startTime = performance.now()

    const sectionsByCourse = {}
    const validSectionsByCourse = {}
    turmas.forEach(t => {
      const code = t.course_code || t.course_id
      if (!sectionsByCourse[code]) {
        sectionsByCourse[code] = []
        validSectionsByCourse[code] = []
      }
      precomputeSlots(t)
      sectionsByCourse[code].push(t)
      if (!this.sectionViolatesHardBlock(t, hardBlocks)) {
        validSectionsByCourse[code].push(t)
      }
    })

    const formatMinutesToTime = (mins) => {
      if (typeof mins !== 'number' || isNaN(mins)) return ''
      const h = Math.floor(mins / 60)
      const m = mins % 60
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }

    const reasons = []
    // unavailableReasons: disciplina simplesmente não tem turma cadastrada em nenhum currículo
    // neste período - normal pra semestres futuros, não é um conflito real.
    // restrictedReasons: a turma existe neste período, mas só foi importada/aberta pro OUTRO
    // currículo - não é "sem dado", é uma restrição real que vale a pena o aluno conferir.
    // conflictReasons: turmas existem mas colidem entre si ou com bloqueios - problema de verdade.
    const unavailableReasons = []
    const restrictedReasons = []
    const conflictReasons = []
    const unschedulableSubsets = []

    const isSupersetOfKnownUnschedulable = (codesSet) => {
      return unschedulableSubsets.some(known => known.every(k => codesSet.has(k)))
    }
    selectedCourses.forEach(c => {
      const code = c.code || c.id
      const secs = sectionsByCourse[code] || []
      if (secs.length === 0) {
        if (otherCurriculumCodes.has(String(code).toUpperCase())) {
          const msg = `A disciplina "${c.name || code}" tem turma neste semestre, mas só aberta para o outro currículo. Confirme no Portal do Aluno se abre vaga para o seu currículo também.`
          reasons.push(msg)
          restrictedReasons.push(msg)
        } else {
          const msg = `A disciplina "${c.name || code}" não possui turmas oferecidas para o seu curso neste semestre.`
          reasons.push(msg)
          unavailableReasons.push(msg)
        }
        unschedulableSubsets.push([code])
      } else if ((validSectionsByCourse[code] || []).length === 0) {
        const uniqueSecSlots = new Set()
        const uniqueBlocks = new Set()

        secs.forEach(section => {
          const slots = section._precomputed_slots || []
          slots.forEach(s => {
            hardBlocks.forEach(hb => {
              const hbDayNorm = normalizeDay(hb.day_of_week || hb.dia)
              if (hbDayNorm && hbDayNorm === s.dayNorm) {
                const startHb = timeToMinutes(hb.start_time || hb.horario_inicio)
                const endHb = timeToMinutes(hb.end_time || hb.horario_fim)
                if (s.start < endHb && startHb < s.end) {
                  uniqueSecSlots.add(`${s.dayNorm} (${formatMinutesToTime(s.start)} às ${formatMinutesToTime(s.end)})`)
                  uniqueBlocks.add(`${hbDayNorm} (${formatMinutesToTime(startHb)} às ${formatMinutesToTime(endHb)})`)
                }
              }
            })
          })
        })

        const secSlotsStr = Array.from(uniqueSecSlots).join('; ')
        const blocksStr = Array.from(uniqueBlocks).join('; ')
        let msg = `A disciplina "${c.name || code}" possui todas as suas turmas em colisão com as restrições e bloqueios de horário informados.`
        if (blocksStr) {
          msg += `\n• Turmas da disciplina ocorrem em: ${secSlotsStr || 'horários bloqueados'}\n• Colidem diretamente com os bloqueios em: ${blocksStr}`
        }
        reasons.push(msg)
        conflictReasons.push(msg)
        unschedulableSubsets.push([code])
      }
    })
    for (let i = 0; i < selectedCourses.length; i++) {
      for (let j = i + 1; j < selectedCourses.length; j++) {
        if (performance.now() - startTime > 1200) break
        const cA = selectedCourses[i]
        const cB = selectedCourses[j]
        const codeA = cA.code || cA.id
        const codeB = cB.code || cB.id

        const codesSet = new Set([codeA, codeB])
        if (isSupersetOfKnownUnschedulable(codesSet)) {
          continue
        }

        const secsA = validSectionsByCourse[codeA] || []
        const secsB = validSectionsByCourse[codeB] || []

        if (secsA.length > 0 && secsB.length > 0) {
          let allConflict = true
          const overlapSlots = new Set()

          for (const sA of secsA) {
            for (const sB of secsB) {
              let pairConflict = false
              const slotsA = sA._precomputed_slots || []
              const slotsB = sB._precomputed_slots || []
              for (let m = 0; m < slotsA.length; m++) {
                const slA = slotsA[m]
                for (let n = 0; n < slotsB.length; n++) {
                  const slB = slotsB[n]
                  if (slA.dayNorm === slB.dayNorm && slA.start < slB.end && slB.start < slA.end) {
                    pairConflict = true
                    const ovStart = Math.max(slA.start, slB.start)
                    const ovEnd = Math.min(slA.end, slB.end)
                    overlapSlots.add(`${slA.dayNorm} (${formatMinutesToTime(ovStart)} às ${formatMinutesToTime(ovEnd)})`)
                  }
                }
              }
              if (!pairConflict) {
                allConflict = false
                break
              }
            }
            if (!allConflict) break
          }

          if (allConflict) {
            const overlapStr = Array.from(overlapSlots).join('; ')
            let msg = `Coincidência direta de horários: As disciplinas "${cA.name || codeA}" e "${cB.name || codeB}" entram em conflito em todas as opções de turmas disponíveis.`
            if (overlapStr) {
              msg += `\n• Coincidência obrigatória nos horários: ${overlapStr}`
            }
            reasons.push(msg)
            conflictReasons.push(msg)
            unschedulableSubsets.push([codeA, codeB])
          }
        }
      }
    }
    const testSubsetsOfSize = (size, startIdx, currentSubset) => {
      if (reasons.length >= 10 || performance.now() - startTime > 1500) return
      if (currentSubset.length === size) {
        const codesSet = new Set(currentSubset.map(c => c.code || c.id))
        if (!isSupersetOfKnownUnschedulable(codesSet)) {
          const res = this.generateRankedSchedules({
            selectedCourses: currentSubset,
            restrictions: hardBlocks,
            turmas,
            limit: 1
          })
          if (res.length === 0) {
            const names = currentSubset.map(c => `"${c.name || c.code}"`).join(', ')
            const indirectMsg = `Incompatibilidade indireta entre ${size} disciplinas: O conjunto formado por ${names} não pode ser cursado junto pois a escolha da turma de uma disciplina bloqueia os horários das únicas turmas restantes das outras. Ao remover qualquer uma dessas disciplinas, torna-se possível gerar a grade.`
            reasons.push(indirectMsg)
            conflictReasons.push(indirectMsg)
            unschedulableSubsets.push(Array.from(codesSet))
          }
        }
        return
      }
      for (let i = startIdx; i < selectedCourses.length; i++) {
        currentSubset.push(selectedCourses[i])
        testSubsetsOfSize(size, i + 1, currentSubset)
        currentSubset.pop()
      }
    }

    for (let k = 3; k <= Math.min(6, selectedCourses.length); k++) {
      if (reasons.length >= 10 || performance.now() - startTime > 1500) break
      testSubsetsOfSize(k, 0, [])
    }

    if (reasons.length === 0) {
      const fallbackMsg = 'Não foi possível gerar uma grade sem colisões combinando todas as disciplinas selecionadas e os bloqueios de horário. Tente remover ao menos uma disciplina ou liberar mais horários no seu calendário.'
      reasons.push(fallbackMsg)
      conflictReasons.push(fallbackMsg)
    }

    return { reasons, unavailableReasons, restrictedReasons, conflictReasons }
  }
}

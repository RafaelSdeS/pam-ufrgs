// Controle de faltas: a UFRGS reprova por frequência quem falta a mais de 25% da carga horária.
// A conta é em horas-aula de 50 minutos, porque uma aula de 3h20 vale por duas de 1h40.
import { timeToMinutes } from './schedule'

const MAX_ABSENCE = 0.25
const HOURS_PER_CREDIT = 15
const CLASS_HOUR_MINUTES = 50

// `counts` é { duração em minutos: quantas aulas dessa duração o aluno perdeu }.
export function absenceSummary(courseItems, credits, counts = {}) {
  const minutes = courseItems.map(item => timeToMinutes(item.end_time) - timeToMinutes(item.start_time))
  const durations = [...new Set(minutes)].filter(m => m > 0).sort((a, b) => a - b)
    .map(duration => ({ duration, count: counts[duration] || 0 }))
  const limit = credits * HOURS_PER_CREDIT * MAX_ABSENCE
  const missed = durations.reduce((sum, d) => sum + d.count * d.duration / CLASS_HOUR_MINUTES, 0)
  const shortest = (durations[0]?.duration || 0) / CLASS_HOUR_MINUTES
  return {
    durations,
    exceeded: missed > limit,
    // Quantas aulas (das mais curtas) ainda dá para perder.
    remaining: shortest ? Math.max(0, Math.floor((limit - missed) / shortest)) : 0
  }
}

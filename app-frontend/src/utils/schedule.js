// Regras de grade horária usadas pelo gerador, pelo calendário e pelas exportações (PDF e .ics).
// Uma grade é uma lista de "aulas" (ver sectionToItems); o resto é calculado a partir dela.
import { getCampusFromRoom } from '../data/courseCampus'
import { normalizeText } from './searchUtils'

export const DAY_NAMES = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo']
export const UNKNOWN_CAMPUS = 'Não Informado'

const DAY_INDEX = { seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6, dom: 7 }

// 1 = segunda ... 7 = domingo; null se não for um dia da semana.
export function dayIndex(day) {
  return DAY_INDEX[normalizeText(day).slice(0, 3)] || null
}

export function normalizeDay(day) {
  return DAY_NAMES[dayIndex(day) - 1] ?? String(day ?? '').trim()
}

export function timeToMinutes(time) {
  const [hours, minutes] = String(time || '').split(':').map(Number)
  return (hours || 0) * 60 + (minutes || 0)
}

// Tira o câmpus do texto da sala, que já é mostrado à parte.
export function formatRoom(room) {
  const cleaned = String(room || '').normalize('NFC')
    .replace(/SALA DE AULA/gi, 'Sala')
    .replace(/\s*-?\s*Campus:.*$/i, '')
    .replace(/\s*-?\s*Campus\s+(?:do\s+Vale|Centro|da\s+Sa[uú]de|Litoral\s+Norte|Olhos\s+d'?Água|EAD|Outros).*$/i, '')
    .replace(/^[-\s]+|[-\s]+$/g, '')
  return /^campus/i.test(cleaned) ? '' : cleaned
}

// Verde, azul e roxo, como no PDF (schedulePdf.js). Laranja: outro câmpus ou não informado.
const CAMPUS_COLORS = { Vale: 'success', Centro: 'info', Saúde: 'course4' }

export function campusColor(campus) {
  return CAMPUS_COLORS[campus] || 'warning'
}

// "Câmpus do Vale, Sala 101", para o PDF e o .ics.
export function formatPlace({ campus, room }) {
  const known = campus && campus !== UNKNOWN_CAMPUS
  return [known ? `Câmpus ${campus === 'Vale' ? 'do Vale' : campus}` : 'Câmpus não informado', formatRoom(room)].filter(Boolean).join(', ')
}

// Os câmpus das aulas, na ordem em que aparecem na semana, e os dias de cada um.
export function campusDays(items) {
  const byCampus = new Map()
  sortItems(items).forEach(({ campus = UNKNOWN_CAMPUS, day_of_week }) => {
    byCampus.set(campus, (byCampus.get(campus) || new Set()).add(normalizeDay(day_of_week)))
  })
  return [...byCampus].map(([campus, days]) => ({ campus, days: [...days] }))
}

// Serve para turmas e para aulas.
export function sectionKey({ course_code, section_code }) {
  return `${course_code}_${section_code}`
}

// Uma aula por horário da turma.
export function sectionToItems(section, { courseName, isElective }) {
  return (section.schedules || []).map(sched => ({
    section_code: section.section_code,
    course_code: section.course_code,
    course_name: courseName || section.course_name || section.course_code,
    professor_name: section.professor_name,
    day_of_week: sched.day_of_week,
    start_time: sched.start_time,
    end_time: sched.end_time,
    room: sched.room,
    campus: getCampusFromRoom(sched.room) || UNKNOWN_CAMPUS,
    is_elective: isElective,
    capacity: section.capacity,
    capacity_by_curriculum: section.capacity_by_curriculum
  }))
}

// Refaz as aulas de uma turma da grade com os dados de `section` (a mesma, atualizada, ou outra).
export function replaceSection(items, oldItem, section) {
  return [
    ...withoutSection(items, oldItem),
    ...sectionToItems(section, { courseName: oldItem.course_name, isElective: oldItem.is_elective })
  ]
}

// Uma aula de cada turma da grade.
export function uniqueSections(items) {
  return [...new Map((items || []).map(item => [sectionKey(item), item])).values()]
}

// "Seg 08:30 - 10:10 | Qua 08:30 - 10:10"
export function formatSectionTimes(section) {
  return sortItems(section.schedules).map(s =>
    `${normalizeDay(s.day_of_week).slice(0, 3)} ${s.start_time?.slice(0, 5)} - ${s.end_time?.slice(0, 5)}`).join(' | ') || 'Horário a definir'
}

export function hasTimeConflict(items) {
  return items.some((a, i) => items.slice(i + 1).some(b =>
    sectionKey(a) !== sectionKey(b) && dayIndex(a.day_of_week) === dayIndex(b.day_of_week) &&
    timeToMinutes(a.start_time) < timeToMinutes(b.end_time) && timeToMinutes(b.start_time) < timeToMinutes(a.end_time)))
}

// O que mudou nas turmas desde que a grade foi salva: a grade guarda uma cópia das aulas. `section`
// é a turma de hoje, ou undefined se ela não existe mais.
export function scheduleChanges(items, turmas) {
  const byKey = new Map(turmas.map(t => [sectionKey(t), t]))
  const rooms = list => sortItems(list).map(s => `${formatRoom(s.room)} ${getCampusFromRoom(s.room) || ''}`.trim()).join(', ')
  return uniqueSections(items).flatMap(item => {
    const section = byKey.get(sectionKey(item))
    const saved = items.filter(i => sectionKey(i) === sectionKey(item))
    const change = text => ({ item, section, text: `${item.course_name} (turma ${item.section_code}): ${text}` })
    if (!section) return [change('a turma não existe mais')]

    const times = formatSectionTimes(section)
    const savedTimes = formatSectionTimes({ schedules: saved })
    if (times !== savedTimes) return [change(`o horário mudou de ${savedTimes} para ${times}`)]
    return [
      rooms(saved) !== rooms(section.schedules) && change(`a sala mudou para ${rooms(section.schedules) || 'a definir'}`),
      normalizeText(item.professor_name) !== normalizeText(section.professor_name) && change(`o professor mudou para ${section.professor_name || 'a definir'}`)
    ].filter(Boolean)
  })
}

export function withoutSection(items, section) {
  return items.filter(item => sectionKey(item) !== sectionKey(section))
}

export function countCourses(items) {
  return new Set((items || []).map(item => item.course_code)).size
}

export function sortItems(items) {
  return [...(items || [])].sort((a, b) =>
    (dayIndex(a.day_of_week) || 99) - (dayIndex(b.day_of_week) || 99) ||
    timeToMinutes(a.start_time) - timeToMinutes(b.start_time))
}

// Colunas e faixa de horário do calendário. Segunda a sexta aparecem sempre; sábado e domingo,
// só quando há aula.
export function layoutSchedule(items) {
  const sorted = sortItems(items)
  const days = DAY_NAMES
    .map((name, i) => ({ name, index: i + 1, items: sorted.filter(item => dayIndex(item.day_of_week) === i + 1) }))
    .filter(day => day.index <= 5 || day.items.length > 0)
  if (sorted.length === 0) return { days, startHour: 8, endHour: 22 }

  const firstStart = Math.min(...sorted.map(item => timeToMinutes(item.start_time)))
  const lastEnd = Math.max(...sorted.map(item => timeToMinutes(item.end_time)))
  return {
    days,
    startHour: Math.floor(firstStart / 60),
    endHour: Math.min(23, Math.ceil(lastEnd / 60))
  }
}

// { código: cor do tema }, uma por disciplina.
// ponytail: são 8 cores (theme.js); da nona disciplina em diante elas se repetem.
export function courseColors(items) {
  const codes = [...new Set(items.map(item => item.course_code))].sort()
  return Object.fromEntries(codes.map((code, i) => [code, `course${i % 8 + 1}`]))
}

// Turnos da preferência de horário. Vale a hora em que a aula começa.
export const SHIFTS = [
  { value: 'manha', title: 'Manhã', start_time: '07:00:00', end_time: '12:30:00' },
  { value: 'tarde', title: 'Tarde', start_time: '12:30:00', end_time: '18:00:00' },
  { value: 'noite', title: 'Noite', start_time: '18:00:00', end_time: '23:59:00' }
]

// Números que o aluno usa para comparar grades. Janela é o tempo parado entre aulas do mesmo dia.
export function scheduleStats(items) {
  const days = layoutSchedule(items).days
  const active = days.filter(day => day.items.length > 0)
  const gaps = active.flatMap(day => day.items.slice(1).map((item, i) =>
    Math.max(0, timeToMinutes(item.start_time) - timeToMinutes(day.items[i].end_time))))
  return {
    activeDays: active.length,
    freeDays: days.filter(day => day.items.length === 0).map(day => day.name),
    gapMinutes: gaps.reduce((sum, gap) => sum + gap, 0),
    earliestStart: active.length ? Math.min(...active.map(day => timeToMinutes(day.items[0].start_time))) : null
  }
}

// 90 -> "1h30"
export function formatDuration(minutes) {
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)}h${rest ? String(rest).padStart(2, '0') : ''}`
}

// Aulas no mesmo dia com menos de 1h entre o fim de uma e o começo da outra.
function isTightGap(a, b) {
  if (dayIndex(a.day_of_week) !== dayIndex(b.day_of_week)) return false
  const gap = Math.max(
    timeToMinutes(b.start_time) - timeToMinutes(a.end_time),
    timeToMinutes(a.start_time) - timeToMinutes(b.end_time)
  )
  return gap >= 0 && gap < 60
}

export function hasInterCampusConflict(items) {
  const known = (items || []).filter(item => item.campus && item.campus !== UNKNOWN_CAMPUS)
  return known.some((a, i) => known.slice(i + 1).some(b => a.campus !== b.campus && isTightGap(a, b)))
}

// Câmpus desconhecido e outra aula logo antes ou depois: pode não dar tempo de se deslocar.
export function hasCampusWarning(items, target) {
  if (target.campus !== UNKNOWN_CAMPUS) return false
  return items.some(other => other !== target && isTightGap(other, target))
}

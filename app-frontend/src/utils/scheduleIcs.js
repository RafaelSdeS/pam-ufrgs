// Arquivo .ics (Google Agenda, Outlook, celular) com uma aula semanal por item da grade.
import { dayIndex, formatRoom, sectionKey } from './schedule'

const pad = n => String(n).padStart(2, '0')

function localDateTime(date, time) {
  const [h, m] = String(time).split(':').map(Number)
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(h)}${pad(m || 0)}00`
}

// RFC 5545 pede escape de vírgula, ponto e vírgula e barra invertida em valores de texto.
const escapeText = (str) => String(str || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n')

// Datas no formato "AAAA-MM-DD". Devolve null se nenhuma aula cair no período.
// ponytail: sem line-folding de RFC 5545 (linhas <=75 octetos) - SUMMARY/LOCATION aqui são
// curtos o bastante pra todo client testado aceitar sem folding; revisitar se algum campo
// longo (ex: observação de turma) entrar nesses valores no futuro.
export function buildScheduleIcs(items, startDate, endDate) {
  const start = new Date(`${startDate}T00:00:00`)
  const end = new Date(`${endDate}T23:59:59`)
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '')

  const events = items.flatMap(item => {
    const weekday = dayIndex(item.day_of_week)
    if (!weekday || !item.start_time || !item.end_time) return []
    // Primeira aula a partir do início, seja qual for o dia da semana dele. dayIndex vai de
    // 1 (segunda) a 7 (domingo); Date#getDay, de 0 (domingo) a 6 (sábado).
    const first = new Date(start)
    first.setDate(first.getDate() + ((weekday % 7 - first.getDay() + 7) % 7))
    if (first > end) return []

    return [
      'BEGIN:VEVENT',
      `UID:${sectionKey(item)}-${weekday}-${item.start_time}@pam-ufrgs`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${localDateTime(first, item.start_time)}`,
      `DTEND:${localDateTime(first, item.end_time)}`,
      `RRULE:FREQ=WEEKLY;UNTIL=${localDateTime(end, '23:59').slice(0, -2)}59`,
      `SUMMARY:${escapeText(`${item.course_name || item.course_code} (${item.course_code})`)}`,
      ...(formatRoom(item.room) ? [`LOCATION:${escapeText(formatRoom(item.room))}`] : []),
      'END:VEVENT'
    ]
  })
  if (events.length === 0) return null
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PAM UFRGS//Previsão de Horário//PT', ...events, 'END:VCALENDAR'].join('\r\n')
}

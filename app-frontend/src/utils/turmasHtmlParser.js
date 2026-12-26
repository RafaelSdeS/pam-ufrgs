// Lê o HTML de "Horário das Turmas" do Portal do Aluno enviado pelo usuário em TurmasModal.vue.
// Segue as mesmas regras de parser_portal.py; se o formato do portal mudar, os dois mudam juntos.
import { normalizeDay } from './schedule'

const DAYS = 'Segunda|Terça|Terca|Tera|Quarta|Quinta|Sexta|Sábado|Sabado|Sbado|Domingo'
// O portal às vezes perde o acento: "Tera", "Sbado".
const BROKEN_DAYS = { tera: 'Terça-feira', sbado: 'Sábado' }
const CLASS_START = new RegExp(`;|(?=(?:${DAYS})[a-z-]*\\s+(?:das\\s+)?\\d{1,2}:\\d{2})`, 'i')
const CLASS = new RegExp(`^(${DAYS})[a-z-]*\\s+(?:das\\s+)?(\\d{1,2}:\\d{2})\\s*(?:-|as|às|a)\\s*(\\d{1,2}:\\d{2})\\s*(.*)$`, 'is')

const NAME = "[A-Za-zÀ-ÖØ-öø-ÿ\\s.\\-']+?"
const RESPONSIBLE = 'Respons[a-zÀ-ÖØ-öø-ÿ]*'
const PROFESSOR = new RegExp(
  `(${NAME})\\s*-\\s*(Ministrante|Regente|${RESPONSIBLE})` +
  '(?:\\s+de\\s+\\d{2}/\\d{2}/\\d{4}\\s+a\\s+\\d{2}/\\d{2}/\\d{4})?' +
  `(?:\\s*-\\s*${RESPONSIBLE}(?:\\s+pelo)?(?:\\s+conceito)?)?`, 'gi')
const LEFTOVER_ROLE = new RegExp(`^(?:-\\s*|${RESPONSIBLE}(?:\\s+pelo)?(?:\\s+conceito)?\\s*)+`, 'i')
const ROLE_SEPARATOR = /\s+-\s+(?:Ministrante|Regente|Respons)/i

const toTime = time => `${time.padStart(5, '0')}:00`

function cleanRoom(text) {
  const room = text
    .replace(/^\d+(?=[A-Za-zÀ-ÿ])/, '') // número de créditos colado na sala: "2Sala 101"
    .replace(/\b\d+(?=(?:SALA|LABORAT[OÓ]RIO|AUDIT[OÓ]RIO|PR[EÉ]DIO)\b)/gi, '')
    .replace(/^[-\s(]+|[)\s]+$/g, '')
  return /^\d+$/.test(room) ? '' : room
}

// As aulas costumam vir coladas: "Terça 10:30-12:10 2Sala 101 - Campus: ValeQuinta 10:30-12:10 ...".
export function parseSchedules(text) {
  return text.split(CLASS_START).map(chunk => CLASS.exec(chunk.trim())).filter(Boolean).map(([, day, start, end, room]) => ({
    day_of_week: BROKEN_DAYS[day.toLowerCase()] || normalizeDay(day),
    start_time: toTime(start),
    end_time: toTime(end),
    room: cleanRoom(room)
  }))
}

// "FULANO - Ministrante de 10/08/2026 a 19/12/2026 - Responsável pelo conceito..." -> ['FULANO', ...]
export function parseProfessors(text) {
  if (/^professor não definido\.?$/i.test(text.trim())) return []
  const byRole = { ministrante: [], regente: [], responsavel: [] }
  for (const [, rawName, rawRole] of text.matchAll(PROFESSOR)) {
    const name = rawName.trim().replace(LEFTOVER_ROLE, '').replace(/^[-\s]+|[-\s]+$/g, '')
    const names = byRole[rawRole.toLowerCase()] || byRole.responsavel
    if (name && !names.includes(name)) names.push(name)
  }
  const names = [byRole.ministrante, byRole.regente, byRole.responsavel.slice(0, 1)].find(list => list.length > 0)
  // Fora do formato esperado: fica o que vier antes do papel.
  return names || [text.split(ROLE_SEPARATOR)[0].trim()].filter(Boolean)
}

// Junta os textos da célula sem os espaços entre as tags, como o get_text(strip=True) do Python.
const cellText = node => node.nodeType === Node.TEXT_NODE
  ? node.data.trim()
  : [...node.childNodes].map(cellText).join('')

export function parseTurmasHtml(html, semester) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const table = doc.querySelector('table.modelo1') || doc.querySelector('table')
  if (!table) return []

  const turmas = []
  let course = null
  table.querySelectorAll('tr').forEach((row, index) => {
    const cells = [...row.querySelectorAll('td, th')].map(cellText)
    if (cells.length < 10 || cells[0].includes('Atividades de Ensino') || cells[1].includes('Créditos')) return

    // A disciplina só aparece na primeira das suas turmas.
    const [, code, name] = cells[0].match(/\(([A-Z0-9]+)\)\s*(.*)/) || []
    if (code) course = { code, name: name.trim().replace(/\s+-\s+[A-Z0-9/]+$/, '') }
    if (!course || !cells[2]) return

    const [scheduleText, note = ''] = cells[8].split(/Observa[çc][ãa]o(?:es)?:\s*([\s\S]*)/i)
    const ministrantes = parseProfessors(cells[9])
    turmas.push({
      id: `html-${index}`,
      course_code: course.code,
      course_name: course.name,
      section_code: cells[2],
      semester,
      capacity: /^\d+$/.test(cells[3]) ? Number(cells[3]) : 10,
      observacao: note.replace(/;$/, '').trim(),
      professor_name: ministrantes.join(' e ') || 'Professor não definido',
      ministrantes,
      schedules: parseSchedules(scheduleText)
    })
  })
  return turmas
}

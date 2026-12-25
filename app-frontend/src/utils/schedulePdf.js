// PDF da grade horária: monta uma página A4 com o calendário e o resumo das disciplinas.
import { dataService } from '../services/dataService'
import { curriculumService } from '../services/curriculumService'
import { escapeHtml, printHtml } from './print'
import { formatRoom, layoutSchedule, sectionKey, sortItems, timeToMinutes } from './schedule'

const PALETTES = {
  Centro: { bg: '#e3f2fd', border: '#1976d2', text: '#0d47a1' },
  Vale: { bg: '#e8f5e9', border: '#388e3c', text: '#1b5e20' },
  Saúde: { bg: '#f3e5f5', border: '#8e24aa', text: '#4a148c' }
}
const OTHER_PALETTE = { bg: '#fff3e0', border: '#f57c00', text: '#e65100' }

// Horários a menos de 14 min um do outro se sobrepõem no eixo.
const MIN_LABEL_GAP = 14

const STYLES = `
@page {
  size: A4 landscape;
  margin: 10mm;
}
body {
  font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
  color: #333;
  padding: 15px;
  margin: 0;
  background-color: #fff;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.header-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  border-bottom: 2px solid #1976d2;
  padding-bottom: 8px;
}
.header-bar h1 {
  font-size: 20px;
  color: #1976d2;
  margin: 0;
}
.color-legend {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 10px;
  color: #444;
  flex-wrap: wrap;
}
.legend-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
}
.legend-swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  display: inline-block;
  border-left: 2.5px solid;
  box-sizing: border-box;
}
.swatch-centro {
  background-color: #e3f2fd !important;
  border-color: #1976d2 !important;
  color: #0d47a1 !important;
}
.swatch-vale {
  background-color: #e8f5e9 !important;
  border-color: #388e3c !important;
  color: #1b5e20 !important;
}
.swatch-saude {
  background-color: #f3e5f5 !important;
  border-color: #8e24aa !important;
  color: #4a148c !important;
}
.swatch-outros {
  background-color: #fff3e0 !important;
  border-color: #f57c00 !important;
  color: #e65100 !important;
}
.swatch-elective {
  background-color: #fff !important;
  border-color: #666 !important;
  background-image: repeating-linear-gradient(-45deg, #666, #666 1.5px, transparent 1.5px, transparent 4px) !important;
}
.print-btn {
  padding: 8px 16px;
  background-color: #1976d2;
  color: #fff;
  border: none;
  border-radius: 4px;
  font-weight: bold;
  cursor: pointer;
}

.calendar-container {
  border: 1px solid #e0e0e0;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background-color: #fff;
}
.calendar-header {
  display: flex;
  background-color: #f5f5f5 !important;
  font-weight: bold;
  border-bottom: 1px solid #e0e0e0;
}
.time-axis-header {
  width: 55px;
  border-right: 1px solid #e0e0e0;
  flex-shrink: 0;
}
.day-header-col {
  flex: 1;
  text-align: center;
  padding: 6px 4px;
  font-size: 11px;
  border-right: 1px solid #e0e0e0;
}
.day-header-col:last-child {
  border-right: none;
}
.calendar-body {
  display: flex;
  position: relative;
}
.time-axis {
  width: 58px;
  border-right: 1px solid #e0e0e0;
  background-color: #fafafa !important;
  flex-shrink: 0;
  position: relative;
}
.time-label-container {
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 2px;
  box-sizing: border-box;
  position: relative;
}
.time-label {
  font-size: 8.5px;
  font-weight: bold;
  color: #888;
}
.event-time-marker {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  transform: translateY(-50%);
  pointer-events: none;
  z-index: 4;
}
.event-time-label {
  font-size: 7.5px;
  font-weight: 700;
  color: #1976d2;
  background-color: #e3f2fd !important;
  padding: 1px 3.5px;
  border-radius: 3px;
  border: 0.5px solid #90caf9;
  margin-right: 2px;
  box-shadow: 0 0.5px 1.5px rgba(0,0,0,0.06);
  letter-spacing: -0.2px;
  line-height: 1.1;
}
.event-time-tick {
  width: 5px;
  height: 1.5px;
  background-color: #1976d2 !important;
}
.event-grid-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  border-top: 1px dotted rgba(25, 118, 210, 0.4);
  pointer-events: none;
  z-index: 1;
}
.grid-area {
  flex-grow: 1;
  position: relative;
}
.grid-lines-bg {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
}
.grid-hour-row {
  border-bottom: 1px dashed #e0e0e0;
  box-sizing: border-box;
}
.grid-hour-row:last-child {
  border-bottom: none;
}
.columns-container {
  display: flex;
  position: relative;
  width: 100%;
}
.day-column {
  flex: 1;
  position: relative;
  height: 100%;
  border-right: 1px solid #e0e0e0;
  box-sizing: border-box;
}
.day-column:last-child {
  border-right: none;
}
.class-card {
  position: absolute;
  left: 2.5px;
  right: 2.5px;
  border-radius: 4px;
  padding: 3.5px 5.5px;
  font-size: 9.5px;
  box-sizing: border-box;
  overflow: visible;
  line-height: 1.18;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  z-index: 2;
}
.class-card.short-card {
  padding: 2px 4px;
  font-size: 8.5px;
  line-height: 1.1;
  z-index: 5;
}
.class-card.elective-hatched::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-image: repeating-linear-gradient(
    -45deg,
    currentColor,
    currentColor 2px,
    transparent 2px,
    transparent 8px
  );
  opacity: 0.15;
  pointer-events: none;
  z-index: 1;
}
.class-card.elective-hatched {
  border-right: 1.5px dashed currentColor !important;
  border-top: 1.5px dashed currentColor !important;
  border-bottom: 1.5px dashed currentColor !important;
}
.class-card-title {
  font-weight: bold;
  font-size: 10px;
  margin-bottom: 2px;
  line-height: 1.15;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  position: relative;
  z-index: 2;
  flex-shrink: 0;
}
.class-card.short-card .class-card-title {
  font-size: 9px;
  margin-bottom: 1px;
  -webkit-line-clamp: 1;
}
.class-card-details {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 1px;
  line-height: 1.15;
  position: relative;
  z-index: 2;
  flex-shrink: 0;
}
.class-card.short-card .class-card-details {
  margin-top: 0px;
}
.class-card-details.location-details,
.class-card-details.professor-details {
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.class-card.short-card .class-card-details.location-details,
.class-card.short-card .class-card-details.professor-details {
  -webkit-line-clamp: 1;
}

.page-break {
  page-break-before: always;
  break-before: page;
  padding-top: 15px;
}
.summary-title {
  font-size: 16px;
  font-weight: bold;
  margin: 15px 0 10px 0;
  color: #1976d2;
}
.summary-table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 25px;
}
.summary-table th, .summary-table td {
  border: 1px solid #e0e0e0;
  padding: 8px 10px;
  text-align: left;
  font-size: 11px;
}
.summary-table th {
  background-color: #f5f5f5 !important;
  font-weight: bold;
}

@media print {
  body {
    padding: 0;
  }
  .no-print {
    display: none;
  }
}
`

const hhmm = time => String(time || '').slice(0, 5)

function classCard(item, top, height, isShort) {
  const palette = PALETTES[item.campus] || OTHER_PALETTE
  const color = `color: ${palette.text} !important;`
  const room = escapeHtml(formatRoom(item.room))
  const capacity = dataService.getSectionCapacity(item)
  const capacityHtml = capacity !== null ? ` <span style="font-size: 0.9em; opacity: 0.9;">(👥 ${escapeHtml(capacity)} vagas)</span>` : ''
  const classes = ['class-card', isShort && 'short-card', curriculumService.isElectiveItem(item) && 'elective-hatched'].filter(Boolean).join(' ')
  return `
    <div class="${classes}" style="top: ${top}px; height: ${height}px; background-color: ${palette.bg} !important; border-left: 4px solid ${palette.border} !important; ${color}">
      <div class="class-card-title" style="${color}">${escapeHtml(item.course_name || item.course_code)}</div>
      <div class="class-card-details turma-details" style="${color} opacity: 0.95;"><strong>Turma:</strong> ${escapeHtml(item.section_code)}${capacityHtml}</div>
      ${room ? `<div class="class-card-details location-details" style="${color} opacity: 0.9;">📍 ${room}</div>` : ''}
      ${item.professor_name ? `<div class="class-card-details professor-details" style="${color} opacity: 0.85;"><strong>Prof:</strong> ${escapeHtml(item.professor_name)}</div>` : ''}
    </div>`
}

function calendarHtml(items) {
  const { days, startHour, endHour } = layoutSchedule(items)
  const numHours = endHour - startHour + 1
  // Em A4 paisagem sobram cerca de 620px para a grade, depois do título.
  const hourHeight = Math.min(56, Math.max(36, Math.floor(620 / numHours)))
  const toTop = minutes => (minutes - startHour * 60) * (hourHeight / 60)
  const hours = Array.from({ length: numHours }, (_, i) => startHour + i)

  const columns = days.map(day => {
    const cards = day.items.map(item => {
      const start = timeToMinutes(item.start_time)
      const duration = Math.max(0, timeToMinutes(item.end_time) - start)
      return classCard(item, toTop(start), Math.max(26, duration * (hourHeight / 60) - 3), duration < 75)
    })
    return `<div class="day-column">${cards.join('')}</div>`
  }).join('')

  // Início e fim de cada aula, marcados no eixo no lugar da hora cheia mais próxima.
  const eventMinutes = [...new Set(items.flatMap(item => [timeToMinutes(item.start_time), timeToMinutes(item.end_time)]))]
    .sort((a, b) => a - b)
  const markers = eventMinutes.map((minutes, i) => {
    const isClose = i > 0 && minutes - eventMinutes[i - 1] < MIN_LABEL_GAP
    const label = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
    return `
      <div class="event-time-marker" style="top: ${toTop(minutes)}px;">
        <span class="event-time-label" style="transform: translateY(${isClose ? -10 : -50}%);">${label}</span>
        <div class="event-time-tick"></div>
      </div>`
  }).join('')
  const eventLines = eventMinutes
    .filter(minutes => minutes % 60 !== 0)
    .map(minutes => `<div class="event-grid-line" style="top: ${toTop(minutes)}px;"></div>`)
    .join('')

  const timeLabels = hours.map(hour => {
    const isCovered = eventMinutes.some(minutes => Math.abs(minutes - hour * 60) < MIN_LABEL_GAP)
    return `
      <div class="time-label-container" style="height: ${hourHeight}px;">
        <span class="time-label" style="${isCovered ? 'visibility: hidden;' : ''}">${String(hour).padStart(2, '0')}:00</span>
      </div>`
  }).join('')

  return `
    <div class="calendar-container">
      <div class="calendar-header">
        <div class="time-axis-header"></div>
        ${days.map(day => `<div class="day-header-col">${day.name}</div>`).join('')}
      </div>
      <div class="calendar-body">
        <div class="time-axis">${timeLabels}${markers}</div>
        <div class="grid-area">
          <div class="grid-lines-bg">
            ${hours.map(() => `<div class="grid-hour-row" style="height: ${hourHeight}px;"></div>`).join('')}
            ${eventLines}
          </div>
          <div class="columns-container" style="height: ${numHours * hourHeight}px;">${columns}</div>
        </div>
      </div>
    </div>`
}

function summaryRows(items) {
  const sorted = sortItems(items)
  const keys = [...new Set(sorted.map(sectionKey))]
  return keys.map(key => {
    const sectionItems = sorted.filter(item => sectionKey(item) === key)
    const [item] = sectionItems
    const times = sectionItems.map(s => {
      const room = escapeHtml(formatRoom(s.room))
      return `${escapeHtml(s.day_of_week)} das ${hhmm(s.start_time)} às ${hhmm(s.end_time)}${room ? ` (${room})` : ''}`
    }).join('<br>')
    const observation = dataService.getItemObservation(item)
    return `
      <tr>
        <td><strong>${escapeHtml(item.course_name || item.course_code)}</strong></td>
        <td>${escapeHtml(item.course_code)}</td>
        <td>${escapeHtml(item.section_code)}</td>
        <td>${item.professor_name ? escapeHtml(item.professor_name) : '—'}</td>
        <td>${times}</td>
        <td>${observation ? escapeHtml(observation).replace(/\n/g, '<br>') : '—'}</td>
      </tr>`
  }).join('')
}

export function buildScheduleHtml(items) {
  const title = `Plano de Horário ${dataService.getCurrentSemester()}`
  const hasElective = items.some(item => curriculumService.isElectiveItem(item))
  return `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>${title}</title>
      <style>${STYLES}</style>
    </head>
    <body>
      <div class="header-bar">
        <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
          <h1 style="margin: 0;">${title}</h1>
          <div class="color-legend">
            <span class="legend-item"><span class="legend-swatch swatch-centro"></span>Centro</span>
            <span class="legend-item"><span class="legend-swatch swatch-vale"></span>Vale</span>
            <span class="legend-item"><span class="legend-swatch swatch-saude"></span>Saúde</span>
            <span class="legend-item"><span class="legend-swatch swatch-outros"></span>Outros / EAD</span>
            ${hasElective ? '<span class="legend-item"><span class="legend-swatch swatch-elective"></span>Eletiva</span>' : ''}
          </div>
        </div>
        <button class="print-btn no-print" onclick="window.print()">Imprimir PDF</button>
      </div>
      ${calendarHtml(items)}
      <div class="page-break">
        <div class="summary-title">Resumo das Disciplinas (${dataService.getScheduleTotalCredits(items)} créditos)</div>
        <table class="summary-table">
          <thead>
            <tr>
              <th>Disciplina</th>
              <th>Código</th>
              <th>Turma</th>
              <th>Professor</th>
              <th>Horários e Salas</th>
              <th>Observações</th>
            </tr>
          </thead>
          <tbody>${summaryRows(items)}</tbody>
        </table>
      </div>
    </body>
    </html>`
}

export function printSchedule(items) {
  printHtml(buildScheduleHtml(items))
}

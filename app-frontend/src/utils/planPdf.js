// PDF da previsão de formatura: uma tabela por semestre e o resumo no final.
import { curriculumService } from '../services/curriculumService'
import { getSemesterCards, semesterLabel, sumPlanCredits } from '../services/planService'
import { getCourseCampus } from '../data/courseCampus'
import { getCourseDifficulty, getDifficultyLabel } from '../data/courseDifficulty'
import { escapeHtml, printHtml } from './print'

const STYLES = `
@page { size: A4 portrait; margin: 10mm; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', sans-serif;
  color: #1a1a1a;
  background-color: #fff;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
  line-height: 1.4;
}
.header-container {
  border-bottom: 3px solid #1976d2;
  padding-bottom: 10px;
  margin-bottom: 16px;
}
.header-title {
  font-size: 22px;
  font-weight: 700;
  color: #1976d2;
  margin-bottom: 2px;
}
.header-subtitle {
  font-size: 12px;
  color: #666;
  margin-bottom: 4px;
}
.header-date {
  font-size: 10px;
  color: #999;
}
.semester-block {
  break-inside: avoid;
  margin-bottom: 14px;
  page-break-inside: avoid;
}
.semester-header {
  background-color: #f5f5f5;
  border-left: 4px solid #1976d2;
  padding: 8px 10px;
  margin-bottom: 6px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.semester-number {
  font-size: 13px;
  font-weight: 700;
  color: #1976d2;
}
.semester-info {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.credits-badge {
  background-color: #e3f2fd;
  color: #0d47a1;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
}
.difficulty-badge {
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 9px;
  font-weight: 600;
}
.difficulty-badge.hard {
  background-color: #ffebee;
  color: #c62828;
}
.difficulty-badge.medium {
  background-color: #fff3e0;
  color: #e65100;
}
.summary-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 10px;
}
.summary-table thead tr {
  background-color: #f9f9f9;
  border-bottom: 2px solid #ddd;
}
.summary-table th {
  padding: 6px 5px;
  text-align: left;
  font-weight: 600;
  color: #333;
  border-right: 1px solid #eee;
}
.summary-table th:last-child {
  border-right: none;
}
.summary-table tbody tr {
  border-bottom: 1px solid #f0f0f0;
}
.summary-table tbody tr:nth-child(odd) {
  background-color: #fafafa;
}
.summary-table td {
  padding: 5px;
  border-right: 1px solid #eee;
}
.summary-table td:last-child {
  border-right: none;
}
.col-code { width: 10%; font-weight: 600; }
.col-name { width: 50%; }
.col-credits { width: 6%; text-align: center; }
.col-difficulty { width: 8%; text-align: center; }
.col-campus { width: 18%; text-align: center; }
.summary-section {
  background-color: #f5f5f5;
  border: 1px solid #ddd;
  border-radius: 4px;
  padding: 10px;
  margin-top: 12px;
  font-size: 10px;
  line-height: 1.6;
}
.summary-section strong {
  color: #1976d2;
  display: block;
  margin-bottom: 4px;
}
.summary-item {
  margin-bottom: 3px;
  padding-left: 10px;
}
`

function subjectRow(subject) {
  const { code, name, credits, isPlaceholder } = subject
  return `
    <tr>
      <td class="col-code">${isPlaceholder ? '—' : escapeHtml(code)}</td>
      <td class="col-name">${escapeHtml(name)}</td>
      <td class="col-credits">${credits}</td>
      <td class="col-difficulty">${isPlaceholder ? '—' : getDifficultyLabel(getCourseDifficulty(code)).charAt(0)}</td>
      <td class="col-campus">${(!isPlaceholder && getCourseCampus(code)) || '—'}</td>
    </tr>`
}

function semesterBlock({ index, subjects, totalCredits, difficultyCounts }, limit, startSemester) {
  const { dificil, medio } = difficultyCounts
  return `
    <div class="semester-block">
      <div class="semester-header">
        <div class="semester-number">${semesterLabel(startSemester, index)}</div>
        <div class="semester-info">
          <span class="credits-badge">${totalCredits}/${limit} cr</span>
          ${dificil > 0 ? `<span class="difficulty-badge hard">${dificil} difícil</span>` : ''}
          ${medio > 0 ? `<span class="difficulty-badge medium">${medio} médio</span>` : ''}
        </div>
      </div>
      <table class="summary-table">
        <thead>
          <tr>
            <th class="col-code">Código</th>
            <th class="col-name">Disciplina</th>
            <th class="col-credits">Cr</th>
            <th class="col-difficulty">Dif.</th>
            <th class="col-campus">Campus</th>
          </tr>
        </thead>
        <tbody>${subjects.map(subjectRow).join('')}</tbody>
      </table>
    </div>`
}

// `plan` no formato de Previsões Salvas; sem nome, é a previsão atual.
export function buildPlanHtml({ name = 'Previsão de Formatura', courseCode, startSemester, semesters, creditLimit, semesterCreditLimits = {} }) {
  const cards = getSemesterCards(semesters, courseCode)
  const credits = sumPlanCredits(cards)
  const courseName = curriculumService.getCourseName(courseCode)
  const today = new Date().toLocaleDateString('pt-BR', { year: 'numeric', month: 'long', day: 'numeric' })
  return `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>${escapeHtml(name)} - ${courseName}</title>
      <style>${STYLES}</style>
    </head>
    <body>
      <div class="header-container">
        <div class="header-title">${escapeHtml(name)}</div>
        <div class="header-subtitle">${courseName}</div>
        <div class="header-date">Gerado em ${today}</div>
      </div>
      ${cards.map(card => semesterBlock(card, semesterCreditLimits[card.index] ?? creditLimit, startSemester)).join('')}
      <div class="summary-section">
        <strong>Resumo da Previsão</strong>
        <div class="summary-item"><strong>Semestres restantes:</strong> ${cards.length}${startSemester ? ` (até o fim de ${semesterLabel(startSemester, cards.length - 1)})` : ''}</div>
        <div class="summary-item"><strong>Créditos obrigatórios:</strong> ${credits.mandatory} cr</div>
        <div class="summary-item"><strong>Créditos eletivos:</strong> ${credits.elective} cr</div>
        <div class="summary-item"><strong>Atividades complementares:</strong> ${curriculumService.getGraduationRequirements(courseCode).complementary} cr (não aparecem nos semestres)</div>
        <div class="summary-item" style="margin-top: 6px; font-size: 9px; color: #666;">
          <em>Nota: Verifique sempre a disponibilidade de turmas no Portal do Aluno antes de se matricular. Esta previsão é baseada na oferta atual e pode sofrer alterações.</em>
        </div>
      </div>
    </body>
    </html>`
}

export function printPlan(plan) {
  printHtml(buildPlanHtml(plan))
}

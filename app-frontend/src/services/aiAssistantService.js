import { dataService } from './dataService'
import { curriculumService } from './curriculumService'
import { levenshtein, normalizeText } from '../utils/searchUtils'

const WORKER_URL = import.meta.env.VITE_AI_WORKER_URL

// Nomes informais que as regras de isMentioned não tiram do nome oficial. Passam pelas mesmas
// regras: "Computação Gráfica" também vale por "CG".
const NICKNAMES = {
  ECP99002: ['Introdução à Engenharia'],
  EDU03071: ['Libras'],
  ENG04032: ['Circuitos III'],
  ENG04074: ['Circuitos I'],
  ENG04076: ['Circuitos II'],
  ENG04077: ['Eletrônica I'],
  ENG04078: ['Eletrônica II'],
  ENG04407: ['Conversão I'],
  ENG04408: ['Conversão II'],
  ENG04444: ['Potência'],
  ENG10003: ['Laboratório de Circuitos'],
  FIS01182: ['Eletromagnetismo'],
  INF01043: ['Interação Humano-Computador'],
  INF01046: ['Processamento de Imagens I', 'Visão Computacional I'],
  INF01047: ['Computação Gráfica'],
  INF01075: ['Arquitetura'],
  INF01082: ['Laboratório de Redes'],
  INF01084: ['Redes'],
  INF01085: ['Sistemas Distribuídos'],
  INF01086: ['Circuitos Digitais'],
  INF01120: ['Técnicas de Construção de Programas'], // nome antigo (TCP)
  INF01127: ['Engsoft'],
  INF01142: ['Sisop'],
  INF01175: ['Sistemas Digitais'],
  INF01202: ['Algprog'],
  INF05010: ['Otimização'],
  INF05508: ['Lógica'],
  MAT01032: ['Numérico'],
  MAT01169: ['Numérico'],
  MAT01353: ['Cálculo I'],
  MAT01354: ['Cálculo II'],
  MAT01355: ['Álgebra'],
  MAT01375: ['Discreta'],
  MAT02050: ['Probabilidade'],
  MAT02219: ['Probabilidade']
}

const STOPWORDS = new Set('a ao as com da das de do dos e em na nas no nos o os ou para por pra pro qual quais que quem um uma vi'.split(' '))
// Siglas que também são palavras comuns ("só", "ia", "és", "vc", "pc", "se", "má"): em minúsculas, só valem com o número ("so 1").
const AMBIGUOUS_ACRONYMS = new Set(['so', 'ia', 'es', 'vc', 'pc', 'se', 'ma'])
const ROMAN = /^[ivxl]+$/
const TO_ROMAN = { 1: 'i', 2: 'ii', 3: 'iii', 4: 'iv' }

const compact = (text) => normalizeText(text).replace(/[^a-z0-9]/g, '')
const singular = (word) => word.replace(/ns$/, 'm').replace(/ais$/, 'al').replace(/s$/, '')

// Separa as palavras que importam do numeral ("II"). Mantém as maiúsculas, que distinguem "SO" de "só".
function splitWords(text) {
  const tokens = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/gi) || []
  const isNumeral = (token) => ROMAN.test(token.toLowerCase()) && !STOPWORDS.has(token.toLowerCase())
  return {
    words: tokens.filter(t => t.length > 1 && !isNumeral(t) && !STOPWORDS.has(t.toLowerCase())),
    numerals: new Set(tokens.filter(isNumeral).map(t => t.toLowerCase()))
  }
}

// Mesma palavra, no singular ou plural, abreviada ("circ") ou com um erro de digitação.
function sameWord(nameWord, word, minPrefix) {
  const a = singular(nameWord)
  const b = singular(word)
  return a === b || (word.length >= minPrefix && nameWord.startsWith(word)) || (b.length >= 5 && levenshtein(a, b) <= 1)
}

function isMentioned(name, question) {
  // " - A", " - CIC" etc. no fim do nome são turno ou curso; ninguém escreve isso na pergunta.
  const parts = splitWords(name.split(' - ')[0])
  const nameWords = parts.words.map(w => w.toLowerCase())
  const [numeral] = parts.numerals
  if (nameWords.length === 0) return false

  // Pergunta sem número vale por todas ("circuitos elétricos" traz I e II), menos nos nomes de uma
  // palavra: "cálculo" sozinho pode ser Cálculo Numérico.
  const sameNumeral = Boolean(numeral) && question.numerals.has(numeral)
  if (numeral && !sameNumeral && (question.numerals.size > 0 || nameWords.length === 1)) return false

  // Nome de uma palavra pede abreviação mais longa, senão "num semestre" viraria "numérico".
  const minPrefix = nameWords.length > 1 || sameNumeral ? 3 : 4
  if (nameWords.every(nw => question.words.some(w => sameWord(nw, w.toLowerCase(), minPrefix)))) return true

  const acronym = nameWords.map(w => w[0]).join('')
  return nameWords.length > 1 && question.words.some(w => w.toLowerCase() === acronym &&
    (w === w.toUpperCase() || sameNumeral || !AMBIGUOUS_ACRONYMS.has(acronym)))
}

export function findMentionedCourseCodes(question, courses) {
  const compactQuestion = compact(question)
  const words = splitWords(question
    .replace(/\d{4}\/\d|\d+\s*[ºª°]/g, ' ') // "2026/2" e "3º semestre" não são o número da disciplina
    .replace(/([a-z])([1-4])\b/gi, '$1 $2') // "calc1"
    .replace(/\b[1-4]\b/g, n => TO_ROMAN[n]))

  return new Set(courses
    .filter(({ codigo, nome }) =>
      (compact(codigo) && compactQuestion.includes(compact(codigo))) ||
      [nome || '', ...(NICKNAMES[codigo] || [])].some(name => isMentioned(name, words)))
    .map(c => c.codigo))
}

export const aiAssistantService = {
  async askAssistant(question) {
    if (!WORKER_URL) {
      throw new Error('Assistente de IA não configurado (VITE_AI_WORKER_URL ausente).')
    }

    const courseCode = curriculumService.getSelectedCourse() || 'CIC'
    const waived = new Set(dataService.getWaivedCourses(courseCode))
    const equivalentsOf = code => curriculumService.getEquivalentCourses(code, courseCode)
    const disciplinasCurriculo = curriculumService.getCurriculumSubjects(courseCode)
      .map(s => ({
        codigo: s.code, nome: s.name, semestre: s.semester, creditos: s.credits, pre_requisitos: s.prerequisites,
        ...(s.min_credits_required ? { min_creditos_obrigatorios_requeridos: s.min_credits_required } : {}),
        ...(s.min_elective_credits_required ? { min_creditos_eletivos_requeridos: s.min_elective_credits_required } : {}),
        ...(waived.has(s.code) ? { dispensada: true } : {}),
        ...(equivalentsOf(s.code).length ? { equivalentes: equivalentsOf(s.code).map(code => ({ codigo: code, nome: dataService.getCourseByCode(code, courseCode)?.name })) } : {})
      }))
    const catalogoEletivas = dataService.getElectiveCatalog(courseCode)
      .map(c => ({ codigo: c.code, nome: c.name, creditos: c.credits, pre_requisitos: c.prerequisites }))
    // Em todas as disciplinas: há turma aberta também das que não contam como eletiva.
    const mentionedCodes = findMentionedCourseCodes(question, dataService.getAllCourses(courseCode).map(c => ({ codigo: c.code, nome: c.name })))

    // Só as eletivas com turma neste semestre, as que a pergunta cita e as já concluídas, e só as
    // turmas das disciplinas citadas: tudo junto estouraria o limite de tokens/min da Groq (ver
    // ai-worker/index.js).
    const completed = dataService.getCompletedCourses()
    const relevantCodes = new Set([...dataService.getOfferedTurmas(courseCode).map(t => t.course_code), ...mentionedCodes, ...completed])
    const disciplinasEletivas = catalogoEletivas.filter(c => relevantCodes.has(c.codigo))
    const listedCodes = new Set([...disciplinasCurriculo, ...disciplinasCurriculo.flatMap(c => c.equivalentes || []), ...disciplinasEletivas].map(c => c.codigo))

    const context = {
      curso: `${courseCode} (${curriculumService.getCourseName(courseCode)})`,
      disciplinas_curriculo: disciplinasCurriculo,
      disciplinas_eletivas: disciplinasEletivas,
      disciplinas_concluidas: completed,
      disciplinas_desejadas: dataService.getDesiredCourses(),
      disciplinas_elegiveis: dataService.getEligibleCourses(courseCode).map(c => c.code).filter(code => listedCodes.has(code))
    }

    if (mentionedCodes.size > 0) {
      context.turmas = dataService.getTurmas(courseCode)
        .filter(t => mentionedCodes.has(t.course_code || t.course_id))
        .map(t => ({
          codigo: t.course_code || t.course_id,
          turma: t.section_code,
          professor: (t.professor_name || '').trim() || (Array.isArray(t.ministrantes) ? t.ministrantes.join(', ') : ''),
          horarios: (t.schedules || []).map(s => ({
            dia: s.day_of_week, inicio: (s.start_time || '').slice(0, 5), fim: (s.end_time || '').slice(0, 5), sala: s.room
          }))
        }))
    }

    const response = await fetch(WORKER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, context })
    })

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      const err = new Error(data.error || 'Falha ao consultar o assistente de IA.')
      if (response.status === 429) {
        err.isRateLimit = true
        err.retryAfterSeconds = data.retryAfterSeconds || 20
      }
      throw err
    }

    return data.answer
  }
}

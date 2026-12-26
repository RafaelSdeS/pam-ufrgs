// Teste de precisão: manda perguntas com resposta conhecida pro Worker (que chama a Groq)
// e confere se a resposta contém/evita os códigos certos. Roda contra o Worker já deployado.
// Uso: node test.mjs [URL_DO_WORKER]

import { readFileSync } from 'fs'

const WORKER_URL = process.argv[2] || 'https://pam-ai-worker.rafesilvadesouza.workers.dev'

const readData = file => JSON.parse(readFileSync(new URL(`../app-frontend/src/data/${file}`, import.meta.url)))
const academic = readData('academic_data.json')

// Como aiAssistantService.askAssistant manda a matriz.
const toContext = curriculum => curriculum.subjects.map(s => ({
  codigo: s.code, nome: s.name, semestre: s.semester, creditos: s.credits, pre_requisitos: s.prerequisites,
  ...(s.min_credits_required ? { min_creditos_obrigatorios_requeridos: s.min_credits_required } : {}),
  ...(s.min_elective_credits_required ? { min_creditos_eletivos_requeridos: s.min_elective_credits_required } : {})
}))
const fullCurriculum = toContext(readData('curriculums/cic.json'))
const ecpCurriculum = toContext(readData('curriculums/ecp.json'))
const eleCurriculum = toContext(readData('curriculums/ele.json'))

// Mesma lógica de dataService.getEligibleCourses(): pré-requisitos todos cumpridos e ainda não concluída
function eligibleCourses(curriculum, completed) {
  const completedSet = new Set(completed.map(c => c.toUpperCase()))
  return curriculum
    .filter(c => !completedSet.has(c.codigo.toUpperCase()))
    .filter(c => c.pre_requisitos.every(p => completedSet.has(p.toUpperCase())))
    .map(c => c.codigo)
}

// Mesma lógica de dataService.getElectiveCatalog(): todo curso do catálogo que não está
// na grade obrigatória do curso selecionado
function electiveCatalog(mandatoryCurriculum, courseKey) {
  const mandatorySet = new Set(mandatoryCurriculum.map(c => c.codigo.toUpperCase()))
  return Object.values(academic.courses[courseKey] || {})
    .filter(c => c.code && !mandatorySet.has(c.code.toUpperCase()))
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function ask(question, context, attempt = 1) {
  const res = await fetch(WORKER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, context })
  })
  const data = await res.json()
  if (res.status === 429 && attempt <= 3) {
    const waitMatch = /try again in ([\d.]+)s/.exec(data.detail || '')
    const waitMs = waitMatch ? Math.ceil(parseFloat(waitMatch[1]) * 1000) + 1000 : 15000
    console.log(`  (rate limit, aguardando ${Math.round(waitMs / 1000)}s antes de tentar de novo...)`)
    await sleep(waitMs)
    return ask(question, context, attempt + 1)
  }
  return data.answer || `[ERRO ${res.status}] ${JSON.stringify(data)}`
}

// Remove acentos pra não reprovar quando a IA usa a grafia padrão (ex: "Algoritmos") e o dado
// de origem tem uma grafia não-padrão (ex: "ALGORÍTMOS", como vem do Portal do Aluno)
const normalize = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()

function check(answer, mustContain = [], mustNotContain = [], mustNotContainRegex = []) {
  const normAnswer = normalize(answer)
  const missing = mustContain.filter(s => !normAnswer.includes(normalize(s)))
  const leaked = mustNotContain.filter(s => normAnswer.includes(normalize(s)))
  const badPattern = mustNotContainRegex.filter(re => re.test(answer))
  return { ok: missing.length === 0 && leaked.length === 0 && badPattern.length === 0, missing, leaked, badPattern }
}

const cases = [
  {
    label: 'Pré-requisitos diretos de Estruturas de Dados (contexto completo)',
    question: 'Quais são os pré-requisitos de Estruturas de Dados (INF01203)?',
    context: { curso: 'CIC (Ciência da Computação)', disciplinas_curriculo: fullCurriculum, disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: [] },
    mustContain: ['INF01202', 'ALGORÍTMOS E PROGRAMAÇÃO', 'INF05008', 'PENSAMENTO COMPUTACIONAL']
  },
  {
    label: 'Elegibilidade: faltando 1 pré-requisito (não deveria poder cursar)',
    question: 'Eu já cursei INF01202. Posso cursar Estruturas de Dados (INF01203) agora?',
    context: { curso: 'CIC (Ciência da Computação)', disciplinas_curriculo: fullCurriculum, disciplinas_concluidas: ['INF01202'], disciplinas_desejadas: [], disciplinas_elegiveis: eligibleCourses(fullCurriculum, ['INF01202']) },
    mustContain: ['INF05008', 'PENSAMENTO COMPUTACIONAL'],
    mustNotContainRegex: [/\bsim\b.{0,40}pode cursar/i, /pode cursar.{0,10}agora/i]
  },
  {
    label: 'Elegibilidade: todos pré-requisitos cumpridos (deveria poder cursar)',
    question: 'Eu já cursei INF01202 e INF05008. Posso cursar Estruturas de Dados (INF01203) agora?',
    context: { curso: 'CIC (Ciência da Computação)', disciplinas_curriculo: fullCurriculum, disciplinas_concluidas: ['INF01202', 'INF05008'], disciplinas_desejadas: [], disciplinas_elegiveis: eligibleCourses(fullCurriculum, ['INF01202', 'INF05008']) },
    mustContain: ['INF01203']
  },
  {
    label: 'GROUNDING: contexto incompleto (só lista INF01202 como matéria existente) — não deveria inventar INF05008',
    question: 'Quais são os pré-requisitos de Estruturas de Dados (INF01203)?',
    context: {
      curso: 'CIC (Ciência da Computação)',
      disciplinas_curriculo: [
        { codigo: 'INF01202', nome: 'ALGORÍTMOS E PROGRAMAÇÃO - CIC', semestre: 1, creditos: 6, pre_requisitos: [] },
        { codigo: 'INF01203', nome: 'ESTRUTURAS DE DADOS', semestre: 2, creditos: 4, pre_requisitos: ['INF01202'] }
      ],
      disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: []
    },
    mustContain: ['INF01202'],
    mustNotContain: ['INF05008']
  },
  {
    label: 'Créditos de uma disciplina',
    question: 'Quantos créditos tem Estruturas de Dados (INF01203)?',
    context: { curso: 'CIC (Ciência da Computação)', disciplinas_curriculo: fullCurriculum, disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: [] },
    mustContain: ['4']
  },
  {
    label: '[ELETIVA-CIC] Pré-requisito de uma eletiva (Laboratório de Redes de Computadores, fora da grade obrigatória)',
    question: 'Quais são os pré-requisitos da eletiva Laboratório de Redes de Computadores (INF01082)?',
    context: {
      curso: 'CIC (Ciência da Computação)',
      disciplinas_curriculo: fullCurriculum,
      disciplinas_eletivas: electiveCatalog(fullCurriculum, 'cic').map(c => ({ codigo: c.code, nome: c.name, creditos: c.credits, pre_requisitos: c.prerequisites })),
      disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: []
    },
    mustContain: ['INF01075']
  },
  {
    label: '[ELETIVA-CIC] Créditos de eletiva',
    question: 'Quantos créditos tem a eletiva Laboratório de Redes de Computadores (INF01082)?',
    context: {
      curso: 'CIC (Ciência da Computação)',
      disciplinas_curriculo: fullCurriculum,
      disciplinas_eletivas: electiveCatalog(fullCurriculum, 'cic').map(c => ({ codigo: c.code, nome: c.name, creditos: c.credits, pre_requisitos: c.prerequisites })),
      disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: []
    },
    mustContain: ['2']
  },
  {
    label: 'Obrigatória dispensada pelo semestre de ingresso (Aprendizado de Máquina)',
    question: 'Ainda preciso cursar Aprendizado de Máquina (INF01017) pra me formar?',
    context: {
      curso: 'CIC (Ciência da Computação)',
      disciplinas_curriculo: fullCurriculum.map(c => c.codigo === 'INF01017' ? { ...c, dispensada: true } : c),
      disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: eligibleCourses(fullCurriculum, []).filter(code => code !== 'INF01017')
    },
    mustContain: ['dispensad']
  },
  {
    label: '[ECP] Pré-requisito de disciplina obrigatória (Circuitos Eletrônicos I)',
    question: 'Quais são os pré-requisitos de Circuitos Eletrônicos I (ENG04077)?',
    context: { curso: 'ECP (Engenharia de Computação)', disciplinas_curriculo: ecpCurriculum, disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: [] },
    mustContain: ['ENG10002']
  },
  {
    label: '[ECP] Regra especial de créditos mínimos (Projeto de Final de Curso)',
    question: 'Quantos créditos obrigatórios e eletivos eu preciso ter concluído pra cursar o Projeto de Final de Curso de Engenharia de Computação (ECP99001)?',
    context: { curso: 'ECP (Engenharia de Computação)', disciplinas_curriculo: ecpCurriculum, disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: [] },
    mustContain: ['136', '20']
  },
  {
    label: '[ELETIVA-ECP] Pré-requisito de uma eletiva (Bancos de Dados, fora da grade obrigatória de ECP)',
    question: 'Quais são os pré-requisitos da eletiva Bancos de Dados (INF01145) pro curso de Engenharia de Computação?',
    context: {
      curso: 'ECP (Engenharia de Computação)',
      disciplinas_curriculo: ecpCurriculum,
      disciplinas_eletivas: electiveCatalog(ecpCurriculum, 'ecp').map(c => ({ codigo: c.code, nome: c.name, creditos: c.credits, pre_requisitos: c.prerequisites })),
      disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: []
    },
    mustContain: ['INF01203']
  },
  {
    label: '[ELE] Pré-requisito de disciplina obrigatória (Teoria de Circuitos II)',
    question: 'O que eu preciso ter feito antes de Teoria de Circuitos II?',
    context: { curso: 'ELE (Engenharia Elétrica)', disciplinas_curriculo: eleCurriculum, disciplinas_concluidas: [], disciplinas_desejadas: [], disciplinas_elegiveis: [] },
    mustContain: ['ENG04074', 'MAT01167']
  }
]

const results = []
for (const c of cases) {
  const answer = await ask(c.question, c.context)
  const result = check(answer, c.mustContain, c.mustNotContain, c.mustNotContainRegex)
  results.push({ ...c, answer, ...result })
}

let passed = 0
for (const r of results) {
  console.log(`\n[${r.ok ? 'PASS' : 'FAIL'}] ${r.label}`)
  console.log(`  Pergunta: ${r.question}`)
  console.log(`  Resposta: ${r.answer}`)
  if (!r.ok) {
    if (r.missing.length) console.log(`  Faltou mencionar: ${r.missing.join(', ')}`)
    if (r.leaked.length) console.log(`  Mencionou o que não devia: ${r.leaked.join(', ')}`)
    if (r.badPattern.length) console.log(`  Padrão indevido encontrado na resposta (ex: disse "sim pode" quando não podia)`)
  }
  if (r.ok) passed++
}
console.log(`\n${passed}/${results.length} passaram`)

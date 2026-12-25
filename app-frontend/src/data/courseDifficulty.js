// Estimativa de dificuldade por reputação geral entre alunos do CIC/ECP - não é uma medida oficial.
// Chaves ausentes caem no fallback 'medio' em getCourseDifficulty.
// Classificação revisada a partir das súmulas/planos de ensino oficiais (Portal de Ensino UFRGS,
// dep.ina/planos) baixados para ementas_ufrgs/{cic,ecp,comum}/ na raiz do repo - não só reputação de corredor.
export const COURSE_DIFFICULTY = {
  // Fáceis
  ADM01134: 'facil',
  ECO02254: 'facil',
  ECP99002: 'facil',
  INF01087: 'facil', // Introdução à Ciência da Computação: ambientação de curso, ferramentas e ética - sem prova pesada
  INF01140: 'facil',
  INT00003: 'facil',
  INF05008: 'facil', // Pensamento Computacional N: sala de aula invertida, atividades autônomas via Moodle, sem provas formais
  INF01216: 'facil',
  INF99003: 'facil', // Projeto em Ciência e Inovação: projeto de pesquisa de pequeno porte, sem provas
  INF01217: 'facil',
  INF01043: 'facil', // Interação Humano-Computador: conceitual/projeto de interfaces, sem prova pesada de matemática
  ENG10003: 'facil', // Laboratório de Circuitos Elétricos: prática guiada, verificação da teoria já vista em Circuitos Elétricos I
  INF01082: 'facil', // Laboratório de Redes de Computadores: prática guiada complementar à disciplina teórica
  INF01088: 'facil', // Teste e Verificação de Software: disciplina curta (20h), testes manuais introdutórios, sem rigor formal

  // Difíceis - reservado para filtros clássicos, citados de forma quase unânime
  MAT01353: 'dificil', // Cálculo e Geometria Analítica I-A: duas provas de área, nota mínima 3,0 em cada + média 6,0
  MAT01354: 'dificil', // Cálculo e Geometria Analítica II-A: três provas de área, mínimo 5,0 em cada
  MAT01355: 'dificil', // Álgebra Linear I-A: duas provas, nenhuma nota abaixo de 5,0
  MAT01167: 'dificil',
  MAT01168: 'dificil',
  MAT01169: 'dificil',
  MAT01032: 'dificil', // Cálculo Numérico A: métodos numéricos (interpolação, EDs, sistemas lineares/não lineares), provas de área
  FIS01181: 'dificil',
  FIS01182: 'dificil',
  FIS01183: 'dificil',
  INF05027: 'dificil',
  INF05028: 'dificil',
  INF01142: 'dificil',
  ENG10017: 'dificil',
  ENG04010: 'dificil',
  ENG04077: 'dificil',
  ENG04078: 'dificil',
  ENG10001: 'dificil',
  ENG10002: 'dificil',
  ENG10004: 'dificil',
  ENG10019: 'dificil',
  ENG04434: 'dificil',
  ENG10051: 'dificil',
  INF01085: 'dificil',
  INF01008: 'dificil',
  INF05010: 'dificil',
  INF01001: 'dificil',
  // Confirmadas por conteúdo programático real (ementa pede prova/rigor formal ou projeto avançado):
  INF01113: 'dificil', // Organização de Computadores: pipeline, superescalar, hierarquia de cache, memória virtual/MMU, 2 provas + trabalho com nota mínima
  INF01191: 'dificil', // Arquiteturas Avançadas de Computadores: multiprocessadores/paralelismo, avaliação com monografia
  INF05508: 'dificil', // Lógica para Computação: sistemas dedutivos, prova de completude/correção/consistência
  INF05501: 'dificil', // Teoria da Computação II: máquina de Turing, cálculo lambda, computabilidade/indecidibilidade
  INF01175: 'dificil', // Sistemas Digitais para Computadores A: projeto RTL, ASM, VHDL/síntese para FPGA
  INF01185: 'dificil', // Concepção de Circuitos Integrados I: CMOS, leiaute, dimensionamento, timing/potência
  INF01194: 'dificil', // Concepção de Circuitos Integrados II: fluxo ASIC standard-cell, ferramentas EDA
  // Confirmadas por plano de ensino oficial 2026/2 (ementas.inf.ufrgs.br, baixadas em ~/Downloads):
  INF05029: 'dificil', // Linguagens de Programação I: análise léxica/sintática (LR/LALR), semântica formal, prova de propriedades de LPs
  INF01083: 'dificil', // Linguagens de Programação II: backend de compilador - geração de código intermediário, otimização, geração de código
  INF01086: 'dificil', // Projeto de Circuitos Digitais: síntese lógica (Karnaugh/Quine-McCluskey), HDL, máquinas de estado, projeto RTL

  // Médios (o restante segue o fallback, mas os principais estão listados aqui por clareza)
  INF01202: 'medio',
  INF01203: 'medio', // Estruturas de Dados: conteúdo clássico/construtivo (listas, árvores, grafos), não filtro pesado
  INF05035: 'medio',
  INF05005: 'medio', // Teoria da Computação I: autômatos e linguagens formais, mais mecânico que TC II
  INF01075: 'medio', // Arquitetura de Computadores: versão introdutória, antecede Organização de Computadores na grade
  INF01205: 'medio',
  INF01048: 'medio',
  INF01017: 'medio',
  INF01092: 'medio',
  INF01081: 'medio',
  INF01100: 'medio', // Processamento de Linguagem Natural: modelos de linguagem/redes neurais, avaliação por trabalhos, sem prova de rigor formal citada
  INF01096: 'medio',
  INF01046: 'medio',
  INF01089: 'medio',
  INF01030: 'medio',
  INF01047: 'medio',
  INF01097: 'medio',
  ENG10055: 'medio',
  INF01084: 'medio', // Redes de Computadores e Internet: camadas clássicas (aplicação/transporte/rede/enlace), aulas expositivas + trabalhos
  INF01005: 'medio',
  INF01015: 'medio',
  INF01045: 'medio', // Cibersegurança: 12 trabalhos práticos (criptografia+segurança) + 2 verificações, carga alta mas sem prova formal pesada
  INF01145: 'medio',
  INF01006: 'medio',
  INF01146: 'medio',
  INF05018: 'medio',
  INF01127: 'medio',
  INF01120: 'medio',
  MAT01375: 'medio', // Matemática Discreta B: indução/conjuntos/álgebra booleana com técnicas de demonstração, duas provas
  MAT02050: 'medio',
  MAT02219: 'medio', // Probabilidade e Estatística: conteúdo descritivo/inferencial clássico, três provas com pesos
  INF99004: 'medio', // Projeto Integrador em Computação: avaliação por projeto/MVP em equipe, não por provas
  ECP99001: 'medio', // Projeto de Final de Curso da ECP: mesmo peso dos trabalhos de conclusão abaixo
  'TCC-CIC': 'medio',
  'TG-I-ECP': 'medio',
  'TG-II-ECP': 'medio',

  // Eletivas da matriz oficial sem turma em 2026/2 e sem plano de ensino aqui: estimadas pelo assunto e
  // pelos pré-requisitos.
  EDU03071: 'facil', // Libras
  HUM04020: 'facil',
  LET02720: 'facil',
  INF01016: 'facil',
  INF01021: 'facil',
  INF01039: 'facil',
  INF01049: 'facil',
  INF01215: 'facil',
  INF01002: 'medio',
  INF01014: 'medio',
  INF01023: 'medio',
  INF01034: 'medio',
  INF01037: 'medio',
  INF01038: 'medio',
  INF01059: 'medio',
  INF01090: 'medio',
  INF01093: 'medio',
  INF01095: 'medio',
  INF01098: 'medio',
  INF01099: 'medio',
  INF01107: 'medio',
  INF01121: 'medio',
  INF01124: 'medio',
  INF01209: 'medio',
  INF01213: 'medio',
  INF01214: 'medio',
  INF05001: 'medio',
  INF05004: 'medio',
  INF05019: 'medio',
  ENG04057: 'medio',
  ENG04457: 'medio',
  ENG04476: 'medio',
  ENG10005: 'medio',
  ENG10032: 'medio',
  ENG10052: 'medio',
  ENG10054: 'medio',
  INF01009: 'dificil', // Computação Gráfica II
  INF01018: 'dificil', // continua Sistemas Distribuídos (INF01085)
  INF01056: 'dificil', // Desafios de Programação: algoritmos de competição
  INF01091: 'dificil', // continua Programação Paralela (INF01008), como a INF01094
  INF01094: 'dificil',
  INF01112: 'dificil', // continua Arquitetura de Computadores: pipeline e hierarquia de memória
  INF05003: 'dificil', // teoria e provas formais, como as três abaixo
  INF05006: 'dificil',
  INF05512: 'dificil',
  INF05515: 'dificil',
  ENG04038: 'dificil', // eletrônica analógica e microeletrônica, como as cinco abaixo
  ENG04055: 'dificil',
  ENG04061: 'dificil',
  ENG04063: 'dificil',
  ENG04064: 'dificil',
  ENG04065: 'dificil',
  ENG04477: 'dificil', // continua Sistemas e Sinais (ENG10017), como as duas abaixo
  ENG10018: 'dificil',
  ENG10026: 'dificil',

  // Tópicos Especiais: o assunto muda a cada semestre. Classificados pelo que foi oferecido em 2026/2
  // (observação da turma e plano de ensino); revisar quando importar as turmas de outro semestre. Os
  // sem turma não têm assunto e ficam no fallback.
  INF01053: 'facil', // Produção de Software com IA: 2 créditos, só trabalhos e relatórios
  INF01060: 'medio', // equivalente a INF99004 (Projeto Integrador em Computação)
  INF01063: 'medio', // Software de Baixa Energia: uma prova e dois trabalhos práticos
  INF01076: 'medio', // equivalente a INF01017 (Aprendizado de Máquina)
  INF01077: 'dificil', // equivalente a INF01008 (Programação Paralela)
  INF01078: 'medio', // equivalente a INF01045 (Cibersegurança)
  INF01079: 'medio', // equivalente a INF01100 (Processamento de Linguagem Natural)
  INF01080: 'dificil', // Aprendizado por Reforço: três provas teóricas, laboratórios, seminário e projeto
  INF05030: 'medio', // Interpretabilidade de Aprendizado de Máquina: questionário, projetos e laboratórios
  INF05032: 'dificil', // Computação Quântica: espaços de Hilbert e algoritmos quânticos, listas, dois projetos e prova final
  INF05033: 'facil' // espelho de INF99003 (Projeto em Ciência e Inovação)
}

const LABELS = { facil: 'Fácil', medio: 'Médio', dificil: 'Difícil' }
const COLORS = { facil: 'success', medio: 'warning', dificil: 'error' }

export function getCourseDifficulty(code) {
  return COURSE_DIFFICULTY[String(code).toUpperCase()] || 'medio'
}

export function getDifficultyLabel(difficulty) {
  return LABELS[difficulty] || LABELS.medio
}

export function getDifficultyColor(difficulty) {
  return COLORS[difficulty] || COLORS.medio
}

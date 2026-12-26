// Câmpus onde cada disciplina é ministrada, por prefixo de departamento do código.
// Conferido contra o campo "room" das turmas em academic_data.json, que já traz o
// sufixo "- Campus: X" retornado pelo Portal do Aluno.
// Prefixos sem entrada aqui (TCC, TG-*, INT - varia por turma) não exibem câmpus.
const CAMPUS_BY_PREFIX = {
  INF: 'Vale',   // Instituto de Informática
  MAT: 'Vale',   // Instituto de Matemática e Estatística
  FIS: 'Vale',   // Instituto de Física
  ENG: 'Centro', // Escola de Engenharia
  ADM: 'Centro', // Escola de Administração
  ECO: 'Centro', // Faculdade de Ciências Econômicas
  ECP: 'Centro', // Coordenação do curso de Engenharia de Computação
  ELE: 'Centro', // Coordenação do curso de Engenharia Elétrica
  ARQ: 'Centro', // Faculdade de Arquitetura
  BIO: 'Centro', // só o Fundamento de Ecologia Aplicada, dado no Centro
  DIR: 'Centro', // Faculdade de Direito
  EDU: 'Centro', // Faculdade de Educação
  MED: 'Centro', // Faculdade de Medicina
  IPH: 'Vale',   // Instituto de Pesquisas Hidráulicas
  QUI: 'Vale',   // Instituto de Química
}

// Exceções ao prefixo.
const CAMPUS_BY_COURSE = {
  ENG02213: 'Vale' // Materiais Elétricos e Magnéticos: a única da Engenharia da lista que é toda no Vale
}

export function getCourseCampus(code) {
  const upper = String(code || '').toUpperCase()
  return CAMPUS_BY_COURSE[upper] || CAMPUS_BY_PREFIX[upper.match(/^[A-Z]+/)?.[0]] || null
}

export function getCampusFromRoom(room) {
  return String(room || '').match(/Campus:\s*(.+)$/)?.[1]?.trim() || null
}

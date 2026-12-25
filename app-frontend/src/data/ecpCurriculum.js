// Fonte: plone.php?r=relatorio&curso=318&habilitacao=72&curriculo=207 (expõe pré-requisitos e
// carga horária completos, ao contrário da view r=grade usada antes). 36 disciplinas, 148 créditos -
// bate exato com o oficial.
export const ecpSubjects = [
  { code: 'INF01202', name: 'ALGORÍTMOS E PROGRAMAÇÃO - CIC', semester: 1, credits: 6, prerequisites: [] },
  { code: 'MAT01353', name: 'CÁLCULO E GEOMETRIA ANALÍTICA I - A', semester: 1, credits: 6, prerequisites: [] },
  { code: 'FIS01181', name: 'FÍSICA I-C', semester: 1, credits: 6, prerequisites: [] },
  { code: 'ECP99002', name: 'INTRODUÇÃO À ENGENHARIA DE COMPUTAÇÃO', semester: 1, credits: 2, prerequisites: [] },
  { code: 'INF05508', name: 'LÓGICA PARA COMPUTAÇÃO', semester: 1, credits: 4, prerequisites: [] },

  { code: 'MAT01355', name: 'ÁLGEBRA LINEAR I - A', semester: 2, credits: 4, prerequisites: ['MAT01353'] },
  { code: 'INF01075', name: 'ARQUITETURA DE COMPUTADORES', semester: 2, credits: 4, prerequisites: ['INF01202'] },
  { code: 'MAT01354', name: 'CÁLCULO E GEOMETRIA ANALÍTICA II - A', semester: 2, credits: 6, prerequisites: ['MAT01353'] },
  { code: 'INF01203', name: 'ESTRUTURAS DE DADOS', semester: 2, credits: 4, prerequisites: ['INF01202'] },
  { code: 'FIS01182', name: 'FÍSICA GERAL - ELETROMAGNETISMO', semester: 2, credits: 6, prerequisites: ['FIS01181', 'MAT01353'] },
  { code: 'MAT01375', name: 'MATEMÁTICA DISCRETA B', semester: 2, credits: 4, prerequisites: [] },

  { code: 'INF01120', name: 'DESENVOLVIMENTO DE SOFTWARE', semester: 3, credits: 4, prerequisites: ['INF01203'] },
  { code: 'MAT01167', name: 'EQUAÇÕES DIFERENCIAIS II', semester: 3, credits: 6, prerequisites: ['MAT01354', 'MAT01355'] },
  { code: 'FIS01183', name: 'FÍSICA III-C', semester: 3, credits: 6, prerequisites: ['FIS01182'] },
  { code: 'INF01086', name: 'PROJETO DE CIRCUITOS DIGITAIS', semester: 3, credits: 6, prerequisites: ['INF01075'] },
  { code: 'INF05027', name: 'PROJETO E ANÁLISE DE ALGORITMOS I', semester: 3, credits: 4, prerequisites: ['INF01203', 'MAT01353', 'MAT01375'] },

  { code: 'ENG10001', name: 'CIRCUITOS ELÉTRICOS I - C', semester: 4, credits: 4, prerequisites: ['FIS01182', 'MAT01167'] },
  { code: 'MAT01168', name: 'MATEMÁTICA APLICADA II', semester: 4, credits: 6, prerequisites: ['MAT01167'] },
  { code: 'INF01113', name: 'ORGANIZAÇÃO DE COMPUTADORES', semester: 4, credits: 4, prerequisites: ['INF01086'] },
  { code: 'INF05035', name: 'TEORIA DA COMPUTAÇÃO', semester: 4, credits: 4, prerequisites: ['INF05508', 'MAT01375'] },

  { code: 'ENG10002', name: 'CIRCUITOS ELÉTRICOS II - C', semester: 5, credits: 4, prerequisites: ['ENG10001', 'MAT01168'] },
  { code: 'INF01127', name: 'ENGENHARIA DE SOFTWARE N', semester: 5, credits: 4, prerequisites: ['INF01120'] },
  { code: 'INF01175', name: 'SISTEMAS DIGITAIS PARA COMPUTADORES A', semester: 5, credits: 4, prerequisites: ['INF01086'] },
  { code: 'INF01142', name: 'SISTEMAS OPERACIONAIS I N', semester: 5, credits: 4, prerequisites: ['INF01075', 'INF01203'] },
  { code: 'ENG04010', name: 'TEORIA ELETROMAGNÉTICA E ONDAS', semester: 5, credits: 4, prerequisites: ['FIS01183', 'MAT01168'] },

  { code: 'ENG04077', name: 'CIRCUITOS ELETRÔNICOS I', semester: 6, credits: 6, prerequisites: ['ENG10002'] },
  { code: 'INF01185', name: 'CONCEPÇÃO DE CIRCUITOS INTEGRADOS I', semester: 6, credits: 4, prerequisites: ['ENG10001', 'INF01086'] },
  { code: 'ENG10003', name: 'LABORATÓRIO DE CIRCUITOS ELÉTRICOS', semester: 6, credits: 2, prerequisites: ['ENG10002'] },
  { code: 'INF01082', name: 'LABORATÓRIO DE REDES DE COMPUTADORES', semester: 6, credits: 2, prerequisites: ['INF01075'] },
  { code: 'INF01084', name: 'REDES DE COMPUTADORES E INTERNET', semester: 6, credits: 4, prerequisites: ['INF01075'] },

  { code: 'INF01194', name: 'CONCEPÇÃO DE CIRCUITOS INTEGRADOS II', semester: 7, credits: 4, prerequisites: ['INF01175', 'INF01185'] },
  { code: 'INF01085', name: 'SISTEMAS DISTRIBUÍDOS E TOLERANTES A FALHAS', semester: 7, credits: 4, prerequisites: ['INF01142'] },

  { code: 'MAT02219', name: 'PROBABILIDADE E ESTATÍSTICA', semester: 4, credits: 4, prerequisites: ['MAT01353'] },

  // ECP99001 e TG-I-ECP exigem oficialmente "Créditos Eletivos - 30 e Créditos Obrigatórios - 150"
  // (confirmado no HTML de plone.php?r=relatorio, não é rótulo de carga horária). Como o total
  // obrigatório da grade inteira é 148 (menor que 150), o limiar oficial é matematicamente
  // inatingível aqui - usamos 146 (148 menos os próprios 2cr do ECP99001, que não podem contar
  // como pré-requisito de si mesmo) como teto real, equivalente a "só depois de todas as outras
  // obrigatórias", em vez do número literal.
  { code: 'ECP99001', name: 'PROJETO DE FINAL DE CURSO DE ENGENHARIA DE COMPUTAÇÃO', semester: 9, credits: 2, prerequisites: [], min_credits_required: 146, min_elective_credits_required: 30 },
  { code: 'TG-I-ECP', name: 'TRABALHO DE GRADUAÇÃO I - ECP', semester: 9, credits: 0, prerequisites: [], min_credits_required: 146, min_elective_credits_required: 30 },
  { code: 'TG-II-ECP', name: 'TRABALHO DE GRADUAÇÃO II - ECP', semester: 10, credits: 0, prerequisites: ['ECP99001', 'TG-I-ECP'] }
]

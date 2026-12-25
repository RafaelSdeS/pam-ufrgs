import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { ICON_BY_CATEGORY, parsePlano } from './planoParser.js'

const outline = sections => sections.map(s => [s.category, s.title])
const lines = (...list) => list.join('\n')

describe('parsePlano', () => {
  it('splits the current template, without the page headers and footers', () => {
    const sections = parsePlano(lines(
      '                    PLANO DE ENSINO',
      '                                        Data de Emissão: 15/08/2026',
      '',
      'Dados de identificação',
      'Período Letivo: 2026/2',
      '',
      'Súmula',
      'Fundamentos da computação quântica.',
      '',
      'Currículos',
      '          Currículos                     Etapa Aconselhada     Natureza',
      'BACHARELADO EM CIÊNCIA DA COMPUTAÇÃO                           Eletiva',
      'ENGENHARIA DE COMPUTAÇÃO',
      '',
      'Conteúdo Programático',
      'Semana: 1',
      '                    Página 1',
      'Título: Qubits',
      '',
      'Critérios de avaliação',
      'Duas listas e uma prova.'
    ))
    // As linhas da tabela de currículos também são só maiúsculas, mas não são cabeçalhos.
    expect(outline(sections)).toEqual([
      ['identificacao', 'Dados de identificação'],
      ['sumula', 'Súmula'],
      ['curriculos', 'Currículos'],
      ['conteudo', 'Conteúdo Programático'],
      ['avaliacao', 'Critérios de avaliação']
    ])
    expect(sections[3].text).toBe('Semana: 1\nTítulo: Qubits')
  })

  it('splits an old template: numbered headers, in capitals, with a colon or a longer name', () => {
    const sections = parsePlano(lines(
      'DISCIPLINA:     INTERAÇÃO HOMEM-COMPUTADOR',
      '',
      'CRÉDITOS:      4',
      '',
      '1. OBJETIVOS:',
      'Projetar interfaces.',
      '',
      '2 CONTEÚDO PROGRAMÁTICO E CRONOGRAMA DE AULAS',
      'Semana 1',
      '',
      'SISTEMA DE AVALIAÇÃO',
      'Duas provas.'
    ))
    expect(outline(sections)).toEqual([
      ['generic', 'Cabeçalho'], // "CRÉDITOS: 4" é rótulo e valor, não cabeçalho
      ['objetivos', 'Objetivos'],
      ['conteudo', 'Conteúdo Programático e Cronograma de Aulas'],
      ['generic', 'Sistema de Avaliação']
    ])
  })

  it('keeps the whole text in one section when there is no header', () => {
    expect(parsePlano('Plano ainda não cadastrado\r\npelo professor'))
      .toEqual([{ title: 'Plano de Ensino', category: 'generic', text: 'Plano ainda não cadastrado\npelo professor' }])
  })

  it.each(['', '\n \n', null, undefined])('is empty for %j', text => expect(parsePlano(text)).toEqual([]))

  it('reads every syllabus of the app into sections with a title, an icon and a text', () => {
    const folder = join(import.meta.dirname, '../../public/planos_ensino')
    const broken = readdirSync(folder).filter(file => {
      const sections = parsePlano(readFileSync(join(folder, file), 'utf8'))
      return sections.length === 0 || sections.some(s => !s.title || !ICON_BY_CATEGORY[s.category] || !s.text)
    })
    expect(broken).toEqual([])
  })
})

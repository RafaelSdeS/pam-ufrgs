import { describe, it, expect } from 'vitest'

global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
// O pdfjs usa DOMMatrix só de carregar; aqui os históricos são HTML.
global.DOMMatrix ??= class {}
const { pdfParserService } = await import('./pdfParserService.js')

const transcript = (...rows) => new File(
  [`<table>${rows.map(r => `<tr><td>${r}</td></tr>`).join('')}</table>`], 'historico.html', { type: 'text/html' })

describe('parseTranscript (HTML)', () => {
  it('separates known courses from approved ones the app does not know', async () => {
    const result = await pdfParserService.parseTranscript(transcript(
      '(INF01202) ALGORITMOS E PROGRAMACAO - Aprovado',
      '(MAT01353) CALCULO I - Reprovado',
      '(LET01234) LINGUA INGLESA - Aprovado',
      '(BIO99999) ECOLOGIA - Trancado',
      '(CIC) Curso - Aprovado'
    ))
    expect(result.courses.map(c => c.code)).toEqual(['INF01202'])
    expect(result.unrecognized).toEqual(['LET01234'])
  })

  it('reports an expired session', async () => {
    expect(await pdfParserService.parseTranscript(transcript('Sua sessão expirou'))).toMatchObject({ error: 'session_expired' })
  })
})

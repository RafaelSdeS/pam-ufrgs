import { describe, it, expect, vi, afterEach } from 'vitest'

global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
// O pdfjs não roda no Node; aqui cada página do PDF é a lista dos textos que ele extrairia dela.
const pdf = vi.hoisted(() => ({ pages: [] }))
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: pdf.pages.length,
      getPage: async number => ({ getTextContent: async () => ({ items: pdf.pages[number - 1].map(str => ({ str })) }) })
    })
  })
}))
const { pdfParserService } = await import('./pdfParserService.js')
const { curriculumService } = await import('./curriculumService.js')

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

describe('parseTranscript (files as the portal saves them)', () => {
  afterEach(() => curriculumService.setSelectedCourse('CIC'))

  it('uses the current code of a course that changed it', async () => {
    curriculumService.setSelectedCourse('ECP')
    const result = await pdfParserService.parseTranscript(transcript('(ENG10031) INTRODUCAO A ENGENHARIA - Aprovado'))
    expect(result.courses.map(c => c.code)).toEqual(['ECP99002'])
    expect(result.unrecognized).toEqual([])
  })

  // Tabela "Liberações" da matriz oficial de cada curso, depois da reforma de 2026/1.
  it.each([
    ['ECP', { INF01108: ['INF01075'], INF01058: ['INF01086'], INF01124: ['INF05027'], INF05501: ['INF05035'], INF01154: ['INF01082', 'INF01084'], INF01151: ['INF01085'], INF01147: ['INF01083'] }],
    ['CIC', { INF01107: ['INF01087'], INF01108: ['INF01075'], INF01058: ['INF01086'], INF05512: ['INF05027'], INF05515: ['INF05028'], INF05516: ['INF05029'], INF01154: ['INF01082', 'INF01084'], INF01151: ['INF01085'], INF01147: ['INF01083'] }]
  ])('gives credit for the courses that %s replaced', async (course, replacements) => {
    curriculumService.setSelectedCourse(course)
    for (const [old, current] of Object.entries(replacements)) {
      const result = await pdfParserService.parseTranscript(transcript(`(${old}) NOME ANTIGO - Aprovado`))
      expect([old, result.courses.map(c => c.code), result.unrecognized]).toEqual([old, current, []])
    }
  })

  it('reads a page that is not in UTF-8', async () => {
    const latin1 = Uint8Array.from('Sua sessão expirou', char => char.charCodeAt(0))
    expect(await pdfParserService.parseTranscript(new File([latin1], 'historico.html'))).toMatchObject({ error: 'session_expired' })
  })
})

describe('parseTranscript (PDF)', () => {
  const read = (...pages) => {
    pdf.pages = pages
    return pdfParserService.parseTranscript(new File(['%PDF'], 'historico.pdf', { type: 'application/pdf' }))
  }

  it('joins each code to its result, some lines below, on every page', async () => {
    const { courses, unrecognized } = await read(
      ['(INF01202)', 'ALGORITMOS E PROGRAMACAO', '6', 'A', 'Aprovado', '(MAT01353)', 'CALCULO I', 'D', 'Reprovado'],
      ['[MAT01355]', 'ALGEBRA LINEAR', 'Liberação com crédito', '(LET01234)', 'LINGUA INGLESA', 'Aprovado'])
    expect(courses.map(c => c.code)).toEqual(['INF01202', 'MAT01355'])
    expect(unrecognized).toEqual(['LET01234'])
  })

  it('reports a PDF without text, such as a scanned one', async () => {
    expect(await read([' '], [])).toMatchObject({ courses: [], error: 'empty_pdf' })
  })
})

// Link de uma grade: "#/grade/ECP/2026-2/INF01202.A_MAT01353.B2". Só leva códigos (as aulas vêm das
// turmas do app de quem abre) e fica no hash, que o navegador não envia ao servidor.
import courses from '../data/courses.json'
import { uniqueSections } from './schedule'

const SECTION = '[A-Z]{3}\\d{5}\\.[A-Z0-9]{1,6}'
const SHARE_HASH = new RegExp(`^#/grade/(${Object.keys(courses).join('|')})/(\\d{4})-([12])/(${SECTION}(?:_${SECTION}){0,29})$`)

export function buildShareHash(courseCode, semester, items) {
  const sections = uniqueSections(items).map(i => `${i.course_code}.${i.section_code}`)
  return `#/grade/${courseCode}/${semester.replace('/', '-')}/${sections.join('_')}`
}

// Devolve null se não for um link válido: o texto vem de fora.
export function parseShareHash(hash) {
  const [, courseCode, year, half, sections] = SHARE_HASH.exec(hash) || []
  if (!courseCode) return null
  return {
    courseCode,
    semester: `${year}/${half}`,
    sections: sections.split('_').map(section => {
      const [course_code, section_code] = section.split('.')
      return { course_code, section_code }
    })
  }
}

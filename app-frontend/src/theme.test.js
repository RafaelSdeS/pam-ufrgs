import { describe, it, expect } from 'vitest'
import { createVuetify } from 'vuetify'
import { theme } from './theme.js'

const NEUTRAL = ['background', 'surface', 'surface-light']
const TONAL = 0.12 // opacidade do fundo nas variantes "tonal" do Vuetify

const rgb = hex => [1, 2, 3].map(i => parseInt(hex.length === 4 ? hex[i] + hex[i] : hex.slice(2 * i - 1, 2 * i + 1), 16)) // aceita #fff e #ffffff
const mix = (color, base) => color.map((c, i) => c * TONAL + base[i] * (1 - TONAL))
const luminance = color => {
  const [r, g, b] = color.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light + 0.05) / (dark + 0.05)
}

describe.each(['light', 'dark', 'brand'])('tema %s', (name) => {
  const { colors } = createVuetify({ theme }).theme.computedThemes.value[name]
  const names = Object.keys(theme.themes[name].colors).filter(key => !NEUTRAL.includes(key) && !key.startsWith('on-'))

  it.each(names)('%s tem contraste de pelo menos 4,5', (key) => {
    const color = rgb(colors[key])
    for (const surface of [rgb(colors.surface), rgb(colors['surface-light'])]) {
      expect(contrast(color, surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(color, mix(color, surface))).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(color, rgb(colors[`on-${key}`]))).toBeGreaterThanOrEqual(4.5)
  })
})

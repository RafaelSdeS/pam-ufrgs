// Cores do app. course1 a course8 são as das disciplinas no calendário (courseColors). theme.test.js garante que o texto fica legível em cada uma, cheia ou suave ("tonal").
// brand é o das faixas azuis da apresentação (pages/Landing.vue), igual no modo claro e no escuro.
export const theme = {
  themes: {
    light: {
      dark: false,
      colors: {
        primary: '#0F4C81', // Sleek academic deep blue
        secondary: '#1D4ED8',
        error: '#B91C1C',
        warning: '#9A4506',
        info: '#1D4ED8',
        success: '#036B4E',
        course1: '#1D4ED8',
        course2: '#9A3412',
        course3: '#036B4E',
        course4: '#9D1AAA',
        course5: '#7A5200',
        course6: '#0A6580',
        course7: '#5B21B6',
        course8: '#475569',
        background: '#F8FAFC',
        surface: '#FFFFFF'
      }
    },
    dark: {
      dark: true,
      colors: {
        primary: '#7DB8FC',
        secondary: '#7DB8FC',
        error: '#FC9494',
        warning: '#FBBF24',
        info: '#7DB8FC',
        success: '#34D399',
        // Sem isto, o Vuetify põe texto branco nestas, que são claras.
        'on-primary': '#0F172A',
        'on-secondary': '#0F172A',
        'on-info': '#0F172A',
        'on-error': '#0F172A',
        course1: '#93C5FD',
        course2: '#FDBA74',
        course3: '#6EE7B7',
        course4: '#F0ABFC',
        course5: '#FDE047',
        course6: '#67E8F9',
        course7: '#C4B5FD',
        course8: '#CBD5E1',
        background: '#0F172A',
        surface: '#1E293B',
        'surface-light': '#273449'
      }
    }
  }
}

theme.themes.brand = {
  dark: true,
  colors: { ...theme.themes.dark.colors, background: '#0F4C81', surface: '#0A3459', 'surface-light': '#0A3459' }
}

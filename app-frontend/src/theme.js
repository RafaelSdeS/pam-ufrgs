// Cores do app. theme.test.js garante que o texto fica legível em cada uma, cheia ou suave ("tonal").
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
        background: '#0F172A',
        surface: '#1E293B',
        'surface-light': '#273449'
      }
    }
  }
}

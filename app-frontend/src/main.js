import { createApp } from 'vue'
import App from './App.vue'
import './styles.css'
import { theme } from './theme'

import 'vuetify/styles'
import '@mdi/font/css/materialdesignicons.css'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'

const vuetify = createVuetify({
  components,
  directives,
  icons: {
    defaultSet: 'mdi',
  },
  theme: { ...theme, defaultTheme: localStorage.getItem('theme') || 'light' }
})

const app = createApp(App)
app.use(vuetify)
app.mount('#app')
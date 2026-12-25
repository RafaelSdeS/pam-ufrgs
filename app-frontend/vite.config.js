import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    vue(),
  ],
  test: {
    // O Vuetify importa .css de dentro do pacote; o Node sozinho não sabe carregar.
    server: { deps: { inline: ['vuetify'] } },
  },
  server: {
    host: true, // Permite conexão externa (ex: celular) na mesma rede local/VPN
    port: 5173,
  },
})

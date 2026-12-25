import { reactive } from 'vue'

// Um aviso só para o app inteiro: o <v-snackbar> fica no App.vue.
export const snackbar = reactive({ show: false, text: '', color: 'success' })

export function showSnackbar(text, color = 'success') {
  Object.assign(snackbar, { show: true, text, color })
}

import { reactive } from 'vue'

// Um aviso só para o app inteiro: o <v-snackbar> fica no App.vue. O `id` muda a cada aviso para o
// tempo na tela recomeçar.
export const snackbar = reactive({ id: 0, show: false, text: '', color: 'success', onUndo: null })

// Com `onUndo`, o aviso mostra "Desfazer". Vale enquanto o aviso está na tela e a página não muda.
export function showSnackbar(text, color = 'success', onUndo = null) {
  Object.assign(snackbar, { id: snackbar.id + 1, show: true, text, color, onUndo })
}

export function undoLastAction() {
  const { onUndo } = snackbar
  Object.assign(snackbar, { show: false, onUndo: null })
  onUndo?.()
}

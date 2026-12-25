import { showSnackbar } from '../composables/useSnackbar'

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]))
}

// Abre o documento em uma janela nova e chama a impressão do navegador ("Salvar como PDF").
export function printHtml(html) {
  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    showSnackbar('O navegador bloqueou a janela de impressão. Permita pop-ups para este site e tente de novo.', 'warning')
    return
  }
  printWindow.document.write(html.normalize('NFC'))
  printWindow.document.close()
  setTimeout(() => {
    printWindow.focus()
    printWindow.print()
  }, 250)
}

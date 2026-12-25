import { describe, it, expect, vi } from 'vitest'
import { showSnackbar, snackbar, undoLastAction } from './useSnackbar.js'

describe('snackbar', () => {
  it('changes the id on every message, even a repeated one, so its time on screen restarts', () => {
    showSnackbar('Salvo')
    const { id } = snackbar
    showSnackbar('Salvo')
    expect(snackbar).toMatchObject({ id: id + 1, show: true, text: 'Salvo', color: 'success', onUndo: null })
  })

  it('undoes only once, and closes the message', () => {
    const onUndo = vi.fn()
    showSnackbar('Removida', 'info', onUndo)
    undoLastAction()
    undoLastAction()
    expect(onUndo).toHaveBeenCalledOnce()
    expect(snackbar.show).toBe(false)
  })

  it('never undoes an older action from a newer message', () => {
    const onUndo = vi.fn()
    showSnackbar('Removida', 'info', onUndo)
    showSnackbar('Salvo')
    undoLastAction()
    expect(onUndo).not.toHaveBeenCalled()
  })
})

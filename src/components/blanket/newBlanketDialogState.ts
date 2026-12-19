import { create } from 'zustand'

type NewBlanketDialogState = {
  open: boolean
  openDialog: () => void
  closeDialog: () => void
}

/** 被子分类里点「开启新对话」时的选项弹窗：导入聊天记录 / 从零开始（功能待开发） */
export const useNewBlanketDialog = create<NewBlanketDialogState>((set) => ({
  open: false,
  openDialog: () => set({ open: true }),
  closeDialog: () => set({ open: false }),
}))

export const openNewBlanketDialog = (): void => useNewBlanketDialog.getState().openDialog()

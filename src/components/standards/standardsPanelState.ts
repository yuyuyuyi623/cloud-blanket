import { create } from 'zustand'

type StandardsPanelState = {
  open: boolean
  openPanel: () => void
  closePanel: () => void
}

export const useStandardsPanel = create<StandardsPanelState>((set) => ({
  open: false,
  openPanel: () => set({ open: true }),
  closePanel: () => set({ open: false }),
}))

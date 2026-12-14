import { create } from 'zustand'

export type View = 'chat' | 'settings'

interface UiState {
  view: View
  sidebarOpen: boolean
  setView: (v: View) => void
  setSidebarOpen: (open: boolean) => void
  toggleSidebar: () => void
}

export const useUiStore = create<UiState>((set) => ({
  view: 'chat',
  sidebarOpen: typeof window === 'undefined' ? true : window.matchMedia('(min-width: 768px)').matches,
  setView: (view) => set({ view }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
}))

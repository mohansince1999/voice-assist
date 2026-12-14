import { create } from 'zustand'
import { setRequestDefaults } from '../lib/ollama/client'
import { loadSettings, saveSettings, type AppSettings } from '../lib/storage/prefs'

interface SettingsState {
  settings: AppSettings
  update: (patch: Partial<AppSettings>) => void
}

const applyRequestDefaults = (s: AppSettings) => setRequestDefaults({ num_ctx: s.contextLength })

export const useSettingsStore = create<SettingsState>((set, get) => {
  const settings = loadSettings()
  applyRequestDefaults(settings)
  return {
    settings,
    update: (patch) => {
      const next = { ...get().settings, ...patch }
      saveSettings(next)
      applyRequestDefaults(next)
      set({ settings: next })
    },
  }
})

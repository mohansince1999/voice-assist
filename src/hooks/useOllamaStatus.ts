import { useEffect } from 'react'
import { useOllamaStore } from '../store/ollamaStore'
import { useSettingsStore } from '../store/settingsStore'

const POLL_MS = 15000

/** Checks Ollama on start, when the URL changes, on window focus, and periodically. */
export function useOllamaStatus(): void {
  const url = useSettingsStore((s) => s.settings.ollamaUrl)
  const refresh = useOllamaStore((s) => s.refresh)

  useEffect(() => {
    void refresh(url)
    const silent = () => {
      if (document.visibilityState === 'visible') void refresh(url, { silent: true })
    }
    const timer = window.setInterval(silent, POLL_MS)
    window.addEventListener('focus', silent)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', silent)
    }
  }, [url, refresh])
}

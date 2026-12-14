import { useEffect } from 'react'
import { useSettingsStore } from '../store/settingsStore'

/** Keeps the `dark` class on <html> in sync with the theme preference and OS setting. */
export function useTheme(): void {
  const theme = useSettingsStore((s) => s.settings.theme)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    if (theme !== 'system') return
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
}

import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings, SETTINGS_KEY } from '../src/lib/storage/prefs'

describe('settings persistence', () => {
  it('returns defaults when nothing is stored or data is corrupt', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    localStorage.setItem(SETTINGS_KEY, '{not json')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('round-trips through localStorage', () => {
    const s = { ...DEFAULT_SETTINGS, theme: 'dark' as const, selectedModel: 'gemma4:e4b', thinking: true }
    saveSettings(s)
    expect(loadSettings()).toEqual(s)
  })

  it('rejects invalid field values individually', () => {
    expect(sanitizeSettings({ theme: 'neon', keepAlive: 'forever', ollamaUrl: '  ', selectedModel: 5, thinking: 'yes' })).toEqual(DEFAULT_SETTINGS)
    expect(sanitizeSettings({ keepAlive: '-1' }).keepAlive).toBe('-1')
  })
})

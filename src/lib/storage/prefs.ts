import { DEFAULT_OLLAMA_URL } from '../ollama/client'
import type { RoutingMode } from '../router/modelRouter'
import { DEFAULT_VOICE_SETTINGS, sanitizeVoiceSettings, type VoiceSettings } from '../voice/types'

export type ThemePreference = 'system' | 'light' | 'dark'

export interface AppSettings {
  ollamaUrl: string
  theme: ThemePreference
  /** Model chosen in the model selector; null = let the app pick a default. */
  selectedModel: string | null
  /** Ask thinking-capable models to reason before answering. */
  thinking: boolean
  /** How long Ollama keeps a model in memory after a request (Ollama duration string). */
  keepAlive: string
  /** auto = route translation/code/vision to suitable models; manual = always the selected model. */
  routingMode: RoutingMode
  /** Ask the model for a short conversation title after the first reply. */
  autoTitle: boolean
  /** Context window (num_ctx) sent with every request. */
  contextLength: number
  voice: VoiceSettings
}

/** Measured on an RTX 3050 Ti (4 GB): 4K–16K run at the same speed; changing it reloads the model once (~10 s). */
export const CONTEXT_LENGTHS = [4096, 8192, 16384, 32768] as const

export const SETTINGS_KEY = 'mla.settings'

export const DEFAULT_SETTINGS: AppSettings = {
  ollamaUrl: DEFAULT_OLLAMA_URL,
  theme: 'system',
  selectedModel: null,
  thinking: false,
  keepAlive: '10m',
  routingMode: 'auto',
  autoTitle: true,
  contextLength: 8192,
  voice: DEFAULT_VOICE_SETTINGS,
}

const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark']

/** Validate untrusted stored data field-by-field, falling back to defaults. */
export function sanitizeSettings(raw: unknown): AppSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    ollamaUrl: typeof r.ollamaUrl === 'string' && r.ollamaUrl.trim() ? r.ollamaUrl.trim() : DEFAULT_SETTINGS.ollamaUrl,
    theme: THEMES.includes(r.theme as ThemePreference) ? (r.theme as ThemePreference) : DEFAULT_SETTINGS.theme,
    selectedModel: typeof r.selectedModel === 'string' && r.selectedModel ? r.selectedModel : null,
    thinking: typeof r.thinking === 'boolean' ? r.thinking : DEFAULT_SETTINGS.thinking,
    keepAlive:
      typeof r.keepAlive === 'string' && /^(-1|0|\d+[smh]?)$/.test(r.keepAlive) ? r.keepAlive : DEFAULT_SETTINGS.keepAlive,
    routingMode: r.routingMode === 'manual' ? 'manual' : 'auto',
    autoTitle: typeof r.autoTitle === 'boolean' ? r.autoTitle : DEFAULT_SETTINGS.autoTitle,
    contextLength: (CONTEXT_LENGTHS as readonly number[]).includes(r.contextLength as number) ? (r.contextLength as number) : DEFAULT_SETTINGS.contextLength,
    voice: sanitizeVoiceSettings(r.voice),
  }
}

export function loadSettings(storage: Storage | undefined = globalThis.localStorage): AppSettings {
  try {
    const raw = storage?.getItem(SETTINGS_KEY)
    return sanitizeSettings(raw ? JSON.parse(raw) : {})
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    /* storage full or disabled — settings stay in memory for this session */
  }
}

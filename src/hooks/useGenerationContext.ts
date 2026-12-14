import { useCallback } from 'react'
import type { ModelInfo } from '../lib/ollama/types'
import { routeRequest } from '../lib/router/modelRouter'
import type { AppSettings } from '../lib/storage/prefs'
import type { GenerationContext } from '../store/chatStore'
import { useOllamaStore } from '../store/ollamaStore'
import { useSettingsStore } from '../store/settingsStore'

export interface ContextOptions {
  forceSelected?: boolean
  /** Overrides the thinking setting (voice turns skip thinking for speed). */
  thinking?: boolean
  system?: string
}

/** Builds a GenerationContext from settings and installed models. */
export function buildGenerationContext(settings: AppSettings, models: ModelInfo[], opts: ContextOptions = {}): GenerationContext {
  return {
    baseUrl: settings.ollamaUrl,
    thinking: opts.thinking ?? settings.thinking,
    keepAlive: settings.keepAlive,
    autoTitle: settings.autoTitle,
    numCtx: settings.contextLength,
    system: opts.system,
    route: (text, { hasImages, historyHasImages }) =>
      routeRequest({
        text,
        hasImages,
        historyHasImages,
        models,
        selectedModel: settings.selectedModel,
        mode: settings.routingMode,
        forceSelected: opts.forceSelected,
      }),
  }
}

/** Hook form of buildGenerationContext bound to the current settings and models. */
export function useGenerationContext(): (opts?: ContextOptions) => GenerationContext {
  const settings = useSettingsStore((s) => s.settings)
  const models = useOllamaStore((s) => s.models)
  return useCallback((opts) => buildGenerationContext(settings, models, opts), [settings, models])
}

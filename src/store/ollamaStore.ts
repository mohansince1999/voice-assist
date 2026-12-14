import { create } from 'zustand'
import { OllamaClient } from '../lib/ollama/client'
import { describeOllamaError } from '../lib/ollama/errors'
import type { ModelInfo } from '../lib/ollama/types'

export type ConnectionStatus = 'checking' | 'online' | 'offline'

interface OllamaState {
  status: ConnectionStatus
  version: string | null
  models: ModelInfo[]
  error: { title: string; detail: string } | null
  lastChecked: number | null
  /** Re-check connectivity and the installed model list. */
  refresh: (baseUrl: string, opts?: { silent?: boolean }) => Promise<void>
}

let inflight: AbortController | null = null

export const useOllamaStore = create<OllamaState>((set) => ({
  status: 'checking',
  version: null,
  models: [],
  error: null,
  lastChecked: null,
  refresh: async (baseUrl, opts) => {
    inflight?.abort()
    const ctrl = new AbortController()
    inflight = ctrl
    if (!opts?.silent) set({ status: 'checking' })
    const client = new OllamaClient(baseUrl)
    try {
      const version = await client.version({ signal: ctrl.signal, timeoutMs: 4000 })
      const models = await client.listModels({ signal: ctrl.signal, timeoutMs: 8000 })
      if (ctrl.signal.aborted) return
      set({ status: 'online', version, models, error: null, lastChecked: Date.now() })
    } catch (err) {
      if (ctrl.signal.aborted) return
      set({ status: 'offline', version: null, error: describeOllamaError(err, client.baseUrl), lastChecked: Date.now() })
    } finally {
      if (inflight === ctrl) inflight = null
    }
  },
}))

export { resolveActiveModel } from '../lib/router/modelRouter'

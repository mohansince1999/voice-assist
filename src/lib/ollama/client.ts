import { OllamaError } from './errors'
import type {
  ModelCapability,
  ModelInfo,
  OllamaChatRequest,
  OllamaChatResponse,
  OllamaPsResponse,
  OllamaShowResponse,
  OllamaTagModel,
  OllamaTagsResponse,
} from './types'

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434'

const KNOWN_CAPABILITIES: ReadonlySet<string> = new Set<ModelCapability>([
  'completion',
  'vision',
  'audio',
  'tools',
  'thinking',
  'embedding',
  'insert',
])

/**
 * Options added to every /api/chat request (e.g. num_ctx). Ollama reloads a
 * model whenever num_ctx changes, so chat, titles, transcription and OCR must
 * all send the same value — setting it here keeps them consistent.
 */
let requestDefaults: Record<string, unknown> = {}
export function setRequestDefaults(options: Record<string, unknown>): void {
  requestDefaults = { ...options }
}
function withDefaults(body: OllamaChatRequest): OllamaChatRequest {
  return Object.keys(requestDefaults).length ? { ...body, options: { ...requestDefaults, ...body.options } } : body
}

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '')
  if (!trimmed) return DEFAULT_OLLAMA_URL
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
}

export interface RequestOptions {
  signal?: AbortSignal
  /** Milliseconds; omitted = no timeout (chat requests can take long while a model loads). */
  timeoutMs?: number
}

function combineSignals(opts: RequestOptions): AbortSignal | undefined {
  const signals: AbortSignal[] = []
  if (opts.signal) signals.push(opts.signal)
  if (opts.timeoutMs) signals.push(AbortSignal.timeout(opts.timeoutMs))
  if (signals.length === 0) return undefined
  return signals.length === 1 ? signals[0] : AbortSignal.any(signals)
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text()
    try {
      const json = JSON.parse(text) as { error?: string }
      if (json.error) return json.error
    } catch {
      /* not JSON */
    }
    return text || res.statusText
  } catch {
    return res.statusText
  }
}

export class OllamaClient {
  readonly baseUrl: string

  constructor(baseUrl: string = DEFAULT_OLLAMA_URL) {
    this.baseUrl = normalizeBaseUrl(baseUrl)
  }

  private async request<T>(path: string, init: RequestInit, opts: RequestOptions = {}): Promise<T> {
    let res: Response
    try {
      res = await fetch(`${this.baseUrl}${path}`, { ...init, signal: combineSignals(opts) })
    } catch (err) {
      throw this.toFetchError(err)
    }
    if (!res.ok) {
      const message = await readErrorMessage(res)
      if (res.status === 404 && /model .*not found/i.test(message)) {
        throw new OllamaError('model_not_found', message, 404)
      }
      throw new OllamaError('http', message, res.status)
    }
    try {
      return (await res.json()) as T
    } catch (err) {
      throw this.toFetchError(err, 'Response was not valid JSON')
    }
  }

  private toFetchError(err: unknown, fallback?: string): OllamaError {
    if (err instanceof OllamaError) return err
    const name = (err as { name?: string })?.name
    if (name === 'TimeoutError') return new OllamaError('timeout', `Ollama did not respond in time (${this.baseUrl}).`)
    if (name === 'AbortError') return new OllamaError('aborted', 'Request was aborted.')
    if (fallback) return new OllamaError('invalid_response', fallback)
    return new OllamaError('unreachable', `Could not connect to ${this.baseUrl}.`)
  }

  /** GET /api/version — cheap health check. */
  async version(opts: RequestOptions = { timeoutMs: 4000 }): Promise<string> {
    const data = await this.request<{ version?: string }>('/api/version', { method: 'GET' }, opts)
    return data.version ?? 'unknown'
  }

  /** GET /api/tags — installed models. */
  async tags(opts: RequestOptions = { timeoutMs: 8000 }): Promise<OllamaTagModel[]> {
    const data = await this.request<OllamaTagsResponse>('/api/tags', { method: 'GET' }, opts)
    if (!data || !Array.isArray(data.models)) throw new OllamaError('invalid_response', 'Missing "models" in /api/tags response.')
    return data.models
  }

  /** POST /api/show — authoritative model details and capabilities. */
  async show(model: string, opts: RequestOptions = { timeoutMs: 15000 }): Promise<OllamaShowResponse> {
    return this.request<OllamaShowResponse>(
      '/api/show',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) },
      opts,
    )
  }

  /** POST /api/chat with stream:false. */
  async chat(body: OllamaChatRequest, opts: RequestOptions = {}): Promise<OllamaChatResponse> {
    const data = await this.request<OllamaChatResponse>(
      '/api/chat',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...withDefaults(body), stream: false }) },
      opts,
    )
    if (!data?.message || typeof data.message.content !== 'string') {
      throw new OllamaError('invalid_response', 'Missing "message" in /api/chat response.')
    }
    return data
  }

  /** GET /api/ps — models currently loaded in memory. */
  async loadedModels(opts: RequestOptions = { timeoutMs: 3000 }): Promise<string[]> {
    const data = await this.request<OllamaPsResponse>('/api/ps', { method: 'GET' }, opts)
    return (data?.models ?? []).map((m) => m.name)
  }

  /**
   * POST /api/chat with stream:true. Yields each NDJSON chunk as it arrives.
   * Abort via `opts.signal`; Ollama stops generating when the connection closes.
   */
  async *chatStream(body: OllamaChatRequest, opts: RequestOptions = {}): AsyncGenerator<OllamaChatResponse> {
    let res: Response
    try {
      res = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...withDefaults(body), stream: true }),
        signal: combineSignals(opts),
      })
    } catch (err) {
      throw this.toFetchError(err)
    }
    if (!res.ok) {
      const message = await readErrorMessage(res)
      if (res.status === 404 && /model .*not found/i.test(message)) throw new OllamaError('model_not_found', message, 404)
      throw new OllamaError('http', message, res.status)
    }
    if (!res.body) throw new OllamaError('invalid_response', 'Streaming is not supported by this browser.')
    try {
      yield* parseNdjson(res.body)
    } catch (err) {
      throw this.toFetchError(err)
    }
  }

  /**
   * Installed models with capabilities. Uses capabilities from /api/tags when the
   * server provides them, otherwise falls back to /api/show per model.
   */
  async listModels(opts?: RequestOptions): Promise<ModelInfo[]> {
    const tags = await this.tags(opts)
    const models = await Promise.all(
      tags.map(async (t): Promise<ModelInfo> => {
        let caps = t.capabilities
        let details = t.details
        if (!caps) {
          try {
            const shown = await this.show(t.name)
            caps = shown.capabilities
            details = { ...details, ...shown.details }
          } catch {
            caps = []
          }
        }
        return {
          name: t.name,
          family: details?.family,
          parameterSize: details?.parameter_size,
          quantization: details?.quantization_level,
          contextLength: details?.context_length,
          sizeBytes: t.size,
          capabilities: (caps ?? []).filter((c): c is ModelCapability => KNOWN_CAPABILITIES.has(c)),
        }
      }),
    )
    return models.sort((a, b) => a.name.localeCompare(b.name))
  }
}

/** Parses an NDJSON byte stream of Ollama chat chunks, tolerating lines split across reads. */
export async function* parseNdjson(stream: ReadableStream<Uint8Array>): AsyncGenerator<OllamaChatResponse> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const parseLine = (line: string): OllamaChatResponse | null => {
    const trimmed = line.trim()
    if (!trimmed) return null
    let obj: OllamaChatResponse & { error?: string }
    try {
      obj = JSON.parse(trimmed)
    } catch {
      throw new OllamaError('invalid_response', `Could not parse stream chunk: ${trimmed.slice(0, 80)}`)
    }
    if (obj.error) throw new OllamaError('http', obj.error)
    return obj
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const chunk = parseLine(buffer.slice(0, nl))
        buffer = buffer.slice(nl + 1)
        if (chunk) yield chunk
      }
    }
    buffer += decoder.decode()
    const last = parseLine(buffer)
    if (last) yield last
  } finally {
    reader.releaseLock()
  }
}

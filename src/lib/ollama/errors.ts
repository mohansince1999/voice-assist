export type OllamaErrorKind =
  | 'unreachable' // network failure: Ollama not running, wrong URL, or CORS blocked
  | 'http' // Ollama answered with a non-2xx status
  | 'model_not_found'
  | 'aborted'
  | 'timeout'
  | 'invalid_response'

export class OllamaError extends Error {
  readonly kind: OllamaErrorKind
  readonly status?: number

  constructor(kind: OllamaErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'OllamaError'
    this.kind = kind
    this.status = status
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * Ollama's default CORS policy only allows localhost/127.0.0.1 origins.
 * When the app is opened from any other origin, the browser blocks requests
 * and we can only observe a generic network failure.
 */
export function isOriginAllowedByDefault(origin: string = globalThis.location?.origin ?? ''): boolean {
  try {
    const u = new URL(origin)
    if (u.protocol === 'file:') return true
    return LOCAL_HOSTS.has(u.hostname) || u.hostname.endsWith('.localhost')
  } catch {
    return false
  }
}

/** Human-readable explanation + fix for an error, shown in the UI. */
export function describeOllamaError(err: unknown, baseUrl: string): { title: string; detail: string } {
  if (err instanceof OllamaError) {
    switch (err.kind) {
      case 'unreachable': {
        const origin = globalThis.location?.origin ?? ''
        if (!isOriginAllowedByDefault(origin)) {
          return {
            title: 'Blocked by Ollama CORS policy',
            detail:
              `This page is served from ${origin}, which Ollama does not allow by default. ` +
              `Run: sudo systemctl edit ollama → add [Service] Environment="OLLAMA_ORIGINS=${origin}" → sudo systemctl restart ollama.`,
          }
        }
        return {
          title: 'Cannot reach Ollama',
          detail: `No response from ${baseUrl}. Make sure Ollama is running (ollama serve or systemctl start ollama) and the URL in Settings is correct.`,
        }
      }
      case 'model_not_found':
        return { title: 'Model not installed', detail: err.message }
      case 'aborted':
        return { title: 'Stopped', detail: 'Generation was stopped.' }
      case 'timeout':
        return { title: 'Request timed out', detail: err.message }
      case 'http':
        return { title: `Ollama error${err.status ? ` (${err.status})` : ''}`, detail: err.message }
      case 'invalid_response':
        return { title: 'Unexpected response from Ollama', detail: err.message }
    }
  }
  return { title: 'Something went wrong', detail: err instanceof Error ? err.message : String(err) }
}

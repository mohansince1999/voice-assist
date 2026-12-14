import { vi } from 'vitest'

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Installs a fetch mock routed by URL path. */
export function mockFetch(routes: Record<string, (init?: RequestInit) => Response | Promise<Response>>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const handler = routes[url.pathname]
    if (!handler) throw new TypeError('Failed to fetch')
    return handler(init)
  })
}

export const GEMMA4 = {
  name: 'gemma4:e4b',
  model: 'gemma4:e4b',
  size: 6583656505,
  modified_at: '2026-12-14T10:20:56Z',
  digest: 'x',
  details: { family: 'gemma4', parameter_size: '7.5B', quantization_level: 'Q4_K_M', context_length: 131072 },
  capabilities: ['completion', 'vision', 'audio', 'tools', 'thinking'],
}

export const TRANSLATE = {
  name: 'translategemma:latest',
  model: 'translategemma:latest',
  size: 3298875707,
  modified_at: '2026-12-14T10:31:45Z',
  digest: 'y',
  details: { family: 'gemma3', parameter_size: '4.3B', quantization_level: 'Q4_K_M' },
  capabilities: ['completion', 'vision'],
}

/** NDJSON streaming response; `parts` are raw strings so tests can split lines anywhere. */
export function ndjsonResponse(parts: string[], opts: { signal?: AbortSignal | null; hang?: boolean } = {}): Response {
  const enc = new TextEncoder()
  let i = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < parts.length) {
        controller.enqueue(enc.encode(parts[i++]))
        return
      }
      if (!opts.hang) return controller.close()
      // Simulate a long generation that only ends when aborted.
      return new Promise<void>((resolve) => {
        const fail = () => {
          controller.error(new DOMException('Aborted', 'AbortError'))
          resolve()
        }
        if (opts.signal?.aborted) fail()
        else opts.signal?.addEventListener('abort', fail)
      })
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } })
}

export function chunk(content: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ model: 'm', created_at: '', done: false, message: { role: 'assistant', content }, ...extra }) + '\n'
}

export function doneChunk(extra: Record<string, unknown> = {}): string {
  return (
    JSON.stringify({ model: 'm', created_at: '', done: true, message: { role: 'assistant', content: '' }, eval_count: 50, eval_duration: 2e9, ...extra }) + '\n'
  )
}

export const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]
export const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10]
export const WEBP_HEAD = [0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]

export function fakeImage(id: string, head = PNG_HEAD) {
  const bytes = new Uint8Array([...head, 1, 2, 3, 4])
  return { id, name: `${id}.png`, mimeType: 'image/png' as const, size: bytes.length, width: 10, height: 10, blob: new Blob([bytes], { type: 'image/png' }) }
}

/** Base64 of fakeImage(...).blob, as Ollama would receive it. */
export function fakeImageBase64(head = PNG_HEAD): string {
  return btoa(String.fromCharCode(...head, 1, 2, 3, 4))
}

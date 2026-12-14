import { describe, expect, it } from 'vitest'
import { OllamaClient, parseNdjson } from '../src/lib/ollama/client'
import { chunk, doneChunk, jsonResponse, mockFetch, ndjsonResponse } from './helpers'

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const x of it) out.push(x)
  return out
}

describe('parseNdjson', () => {
  it('reassembles lines split across reads, including multi-byte characters', async () => {
    const all = chunk('வணக்கம்') + chunk(' world') + doneChunk()
    const bytes = new TextEncoder().encode(all)
    // Split at awkward byte offsets (inside JSON and inside a Tamil code point).
    const cuts = [3, 17, 18, 40, bytes.length - 5]
    const parts: Uint8Array[] = []
    let prev = 0
    for (const c of cuts) {
      parts.push(bytes.slice(prev, c))
      prev = c
    }
    parts.push(bytes.slice(prev))
    let i = 0
    const stream = new ReadableStream<Uint8Array>({ pull: (ctl) => (i < parts.length ? ctl.enqueue(parts[i++]) : ctl.close()) })
    const chunks = await collect(parseNdjson(stream))
    expect(chunks.map((c) => c.message.content).join('')).toBe('வணக்கம் world')
    expect(chunks.at(-1)?.done).toBe(true)
  })

  it('handles a final line without trailing newline', async () => {
    const chunks = await collect(parseNdjson(ndjsonResponse([chunk('a'), doneChunk().trim()]).body!))
    expect(chunks).toHaveLength(2)
  })

  it('throws on an error object mid-stream', async () => {
    const stream = ndjsonResponse([chunk('a'), JSON.stringify({ error: 'model crashed' }) + '\n']).body!
    await expect(collect(parseNdjson(stream))).rejects.toMatchObject({ kind: 'http', message: 'model crashed' })
  })
})

describe('OllamaClient.chatStream', () => {
  it('streams chunks and sends stream:true', async () => {
    let sent: Record<string, unknown> = {}
    mockFetch({
      '/api/chat': (init) => {
        sent = JSON.parse(String(init?.body))
        return ndjsonResponse([chunk('Hel'), chunk('lo'), doneChunk()])
      },
    })
    const chunks = await collect(new OllamaClient().chatStream({ model: 'm', messages: [] }))
    expect(sent.stream).toBe(true)
    expect(chunks.map((c) => c.message.content).join('')).toBe('Hello')
  })

  it('maps HTTP errors before streaming starts', async () => {
    mockFetch({ '/api/chat': () => jsonResponse({ error: "model 'x' not found" }, 404) })
    await expect(collect(new OllamaClient().chatStream({ model: 'x', messages: [] }))).rejects.toMatchObject({ kind: 'model_not_found' })
  })

  it('reports abort during streaming as "aborted"', async () => {
    const ctrl = new AbortController()
    mockFetch({ '/api/chat': (init) => ndjsonResponse([chunk('partial')], { signal: init?.signal, hang: true }) })
    const seen: string[] = []
    const run = (async () => {
      for await (const c of new OllamaClient().chatStream({ model: 'm', messages: [] }, { signal: ctrl.signal })) {
        seen.push(c.message.content)
        ctrl.abort()
      }
    })()
    await expect(run).rejects.toMatchObject({ kind: 'aborted' })
    expect(seen).toEqual(['partial'])
  })

  it('lists loaded models via /api/ps', async () => {
    mockFetch({ '/api/ps': () => jsonResponse({ models: [{ name: 'gemma4:e4b', model: 'gemma4:e4b', size: 1 }] }) })
    expect(await new OllamaClient().loadedModels()).toEqual(['gemma4:e4b'])
  })
})

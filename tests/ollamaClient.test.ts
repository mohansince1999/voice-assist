import { describe, expect, it } from 'vitest'
import { normalizeBaseUrl, OllamaClient } from '../src/lib/ollama/client'
import { OllamaError } from '../src/lib/ollama/errors'
import { GEMMA4, jsonResponse, mockFetch, TRANSLATE } from './helpers'

describe('normalizeBaseUrl', () => {
  it('adds a scheme and strips trailing slashes', () => {
    expect(normalizeBaseUrl('localhost:11434/')).toBe('http://localhost:11434')
    expect(normalizeBaseUrl(' https://ai.example.test// ')).toBe('https://ai.example.test')
    expect(normalizeBaseUrl('')).toBe('http://localhost:11434')
  })
})

describe('OllamaClient', () => {
  it('lists models with capabilities from /api/tags, sorted by name', async () => {
    mockFetch({ '/api/tags': () => jsonResponse({ models: [TRANSLATE, GEMMA4] }) })
    const models = await new OllamaClient().listModels()
    expect(models.map((m) => m.name)).toEqual(['gemma4:e4b', 'translategemma:latest'])
    expect(models[0].capabilities).toContain('thinking')
    expect(models[1].capabilities).toEqual(['completion', 'vision'])
    expect(models[0].parameterSize).toBe('7.5B')
  })

  it('falls back to /api/show when /api/tags has no capabilities', async () => {
    const { capabilities: _ignored, ...bare } = TRANSLATE
    const fetchMock = mockFetch({
      '/api/tags': () => jsonResponse({ models: [bare] }),
      '/api/show': () => jsonResponse({ capabilities: ['completion', 'vision', 'not-a-real-cap'] }),
    })
    const [model] = await new OllamaClient().listModels()
    expect(model.capabilities).toEqual(['completion', 'vision'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('maps a network failure to "unreachable"', async () => {
    mockFetch({})
    await expect(new OllamaClient().version()).rejects.toMatchObject({ kind: 'unreachable' })
  })

  it('maps a missing model to "model_not_found"', async () => {
    mockFetch({ '/api/chat': () => jsonResponse({ error: "model 'nope' not found" }, 404) })
    const err = await new OllamaClient().chat({ model: 'nope', messages: [] }).catch((e) => e)
    expect(err).toBeInstanceOf(OllamaError)
    expect(err.kind).toBe('model_not_found')
  })

  it('surfaces Ollama error messages for other HTTP failures', async () => {
    mockFetch({ '/api/chat': () => jsonResponse({ error: 'out of memory' }, 500) })
    await expect(new OllamaClient().chat({ model: 'x', messages: [] })).rejects.toMatchObject({
      kind: 'http',
      status: 500,
      message: 'out of memory',
    })
  })

  it('reports aborted requests as "aborted"', async () => {
    mockFetch({
      '/api/chat': (init) =>
        new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
    })
    const ctrl = new AbortController()
    const p = new OllamaClient().chat({ model: 'x', messages: [] }, { signal: ctrl.signal })
    ctrl.abort()
    await expect(p).rejects.toMatchObject({ kind: 'aborted' })
  })

  it('sends stream:false and returns the message', async () => {
    let body: Record<string, unknown> = {}
    mockFetch({
      '/api/chat': (init) => {
        body = JSON.parse(String(init?.body))
        return jsonResponse({ model: 'gemma4:e4b', created_at: '', done: true, message: { role: 'assistant', content: 'hi' } })
      },
    })
    const res = await new OllamaClient('http://127.0.0.1:11434').chat({ model: 'gemma4:e4b', messages: [{ role: 'user', content: 'hello' }] })
    expect(res.message.content).toBe('hi')
    expect(body.stream).toBe(false)
  })

  it('rejects malformed chat responses', async () => {
    mockFetch({ '/api/chat': () => jsonResponse({ done: true }) })
    await expect(new OllamaClient().chat({ model: 'x', messages: [] })).rejects.toMatchObject({ kind: 'invalid_response' })
  })
})

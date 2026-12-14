import { describe, expect, it } from 'vitest'
import { describeOllamaError, isOriginAllowedByDefault, OllamaError } from '../src/lib/ollama/errors'

describe('isOriginAllowedByDefault', () => {
  it('matches Ollama default CORS policy (verified against Ollama 0.40.22)', () => {
    expect(isOriginAllowedByDefault('http://localhost:5173')).toBe(true)
    expect(isOriginAllowedByDefault('http://127.0.0.1:4173')).toBe(true)
    expect(isOriginAllowedByDefault('http://app.localhost:5173')).toBe(true)
    expect(isOriginAllowedByDefault('http://192.168.1.10:5173')).toBe(false)
    expect(isOriginAllowedByDefault('not a url')).toBe(false)
  })
})

describe('describeOllamaError', () => {
  it('explains how to start Ollama when unreachable from an allowed origin', () => {
    // jsdom origin is http://localhost:3000
    const d = describeOllamaError(new OllamaError('unreachable', 'x'), 'http://localhost:11434')
    expect(d.title).toBe('Cannot reach Ollama')
    expect(d.detail).toContain('http://localhost:11434')
  })

  it('falls back for unknown errors', () => {
    expect(describeOllamaError(new Error('boom'), '').detail).toBe('boom')
  })
})

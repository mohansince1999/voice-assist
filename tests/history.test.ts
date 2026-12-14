import { describe, expect, it } from 'vitest'
import { toOllamaHistory } from '../src/lib/chat/history'
import type { ChatMessage } from '../src/lib/chat/types'
import { resolveActiveModel } from '../src/lib/router/modelRouter'
import type { ModelInfo } from '../src/lib/ollama/types'

const msg = (p: Partial<ChatMessage>): ChatMessage => ({ id: Math.random().toString(), conversationId: 'c', role: 'user', content: 'x', createdAt: 0, status: 'done', ...p })

describe('toOllamaHistory', () => {
  it('drops pending, failed and empty assistant turns', () => {
    const history = toOllamaHistory([
      msg({ role: 'user', content: 'q1' }),
      msg({ role: 'assistant', content: 'a1' }),
      msg({ role: 'user', content: 'q2' }),
      msg({ role: 'assistant', content: '', status: 'error' }),
      msg({ role: 'user', content: 'q3' }),
      msg({ role: 'assistant', content: 'partial', status: 'stopped' }),
      msg({ role: 'user', content: 'q4' }),
      msg({ role: 'assistant', content: '', status: 'pending' }),
    ])
    expect(history).toEqual([
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'q2' },
      { role: 'user', content: 'q3' },
      { role: 'assistant', content: 'partial' },
      { role: 'user', content: 'q4' },
    ])
  })
})

describe('resolveActiveModel', () => {
  const m = (name: string, capabilities: ModelInfo['capabilities'] = ['completion']): ModelInfo => ({ name, sizeBytes: 1, capabilities })
  const models = [m('translategemma:latest', ['completion', 'vision']), m('gemma4:e4b'), m('nomic-embed', ['embedding'])]

  it('uses the saved model when installed', () => {
    expect(resolveActiveModel(models, 'translategemma:latest')?.name).toBe('translategemma:latest')
  })

  it('prefers a general model over specialists when nothing valid is saved', () => {
    expect(resolveActiveModel(models, null)?.name).toBe('gemma4:e4b')
    expect(resolveActiveModel(models, 'removed:model')?.name).toBe('gemma4:e4b')
  })

  it('returns null with no chat-capable models', () => {
    expect(resolveActiveModel([m('nomic-embed', ['embedding'])], null)).toBeNull()
  })
})

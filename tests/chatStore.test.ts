import { beforeEach, describe, expect, it } from 'vitest'
import type { ModelInfo } from '../src/lib/ollama/types'
import { routeRequest } from '../src/lib/router/modelRouter'
import * as repo from '../src/lib/storage/conversations'
import { useChatStore, type GenerationContext } from '../src/store/chatStore'
import { chunk, doneChunk, jsonResponse, mockFetch, ndjsonResponse } from './helpers'

const gemma: ModelInfo = { name: 'gemma4:e4b', sizeBytes: 1, capabilities: ['completion', 'vision', 'thinking'] }
const translate: ModelInfo = { name: 'translategemma:latest', sizeBytes: 1, capabilities: ['completion', 'vision'] }

const ctx = (over: Partial<GenerationContext> & { models?: ModelInfo[]; selected?: string } = {}): GenerationContext => ({
  baseUrl: 'http://localhost:11434',
  thinking: false,
  keepAlive: '10m',
  autoTitle: false,
  route: (text) => routeRequest({ text, models: over.models ?? [gemma, translate], selectedModel: over.selected ?? 'gemma4:e4b', mode: 'auto' }),
  ...over,
})

type Body = { model: string; messages: Array<{ role: string; content: string }>; think?: boolean; stream?: boolean; options?: unknown }

/** Mock Ollama: each /api/chat streams the next scripted reply. */
function scriptOllama(replies: Array<string | string[]>, opts: { loaded?: string[] } = {}) {
  const bodies: Body[] = []
  let n = 0
  mockFetch({
    '/api/ps': () => jsonResponse({ models: (opts.loaded ?? ['gemma4:e4b']).map((name) => ({ name, model: name, size: 1 })) }),
    '/api/chat': (init) => {
      const body = JSON.parse(String(init?.body)) as Body
      bodies.push(body)
      if (body.stream === false) return jsonResponse({ model: body.model, created_at: '', done: true, message: { role: 'assistant', content: '"React Basics Explained."' } })
      const r = replies[n++] ?? 'ok'
      const parts = Array.isArray(r) ? r : [r]
      return ndjsonResponse([...parts.map((p) => chunk(p)), doneChunk()])
    },
  })
  return bodies
}

const state = () => useChatStore.getState()
const activeMessages = () => state().messages[state().activeId!] ?? []

describe('chat store', () => {
  beforeEach(() => useChatStore.setState({ conversations: [], messages: {}, activeId: null, busyId: null, loadingModel: null, storageError: null, hydrated: false }))

  it('streams a reply, keeps context and persists to IndexedDB', async () => {
    const bodies = scriptOllama([['Rea', 'ct is a UI library.'], 'Vite is a build tool.'])
    await state().send('  What is React?  ', ctx())
    await state().send('And Vite?', ctx())

    const msgs = activeMessages()
    expect(msgs.map((m) => [m.role, m.content, m.status])).toEqual([
      ['user', 'What is React?', 'done'],
      ['assistant', 'React is a UI library.', 'done'],
      ['user', 'And Vite?', 'done'],
      ['assistant', 'Vite is a build tool.', 'done'],
    ])
    expect(msgs[1].stats?.tokensPerSecond).toBe(25)
    expect(bodies[1].messages).toEqual([
      { role: 'user', content: 'What is React?' },
      { role: 'assistant', content: 'React is a UI library.' },
      { role: 'user', content: 'And Vite?' },
    ])
    expect(bodies[0].stream).toBe(true)
    expect(bodies[0].think).toBe(false)

    // Survives a "reload": fresh store state hydrated from IndexedDB.
    const id = state().activeId!
    useChatStore.setState({ conversations: [], messages: {}, activeId: null })
    await state().hydrate()
    expect(state().conversations[0]).toMatchObject({ id, title: 'What is React?', messageCount: 4, model: 'gemma4:e4b' })
    await state().selectChat(id)
    expect(activeMessages().map((m) => m.content)).toEqual(['What is React?', 'React is a UI library.', 'And Vite?', 'Vite is a build tool.'])
  })

  it('sends translations to TranslateGemma with only the translation prompt', async () => {
    const bodies = scriptOllama(['Hi there', 'காலை வணக்கம்'])
    await state().send('Hello', ctx())
    await state().send('Translate to Tamil: Good morning', ctx())
    const t = bodies[1]
    expect(t.model).toBe('translategemma:latest')
    expect(t.messages).toHaveLength(1)
    expect(t.messages[0].content).toContain('English (en) to Tamil (ta) translator')
    expect(t).not.toHaveProperty('think')
    const reply = activeMessages()[3]
    expect(reply).toMatchObject({ model: 'translategemma:latest', intent: 'translate', content: 'காலை வணக்கம்' })
    expect(reply.routeNote).toMatch(/translategemma/)
  })

  it('records an error message when the route is blocked, without calling Ollama', async () => {
    const bodies = scriptOllama([])
    await state().send('hello', ctx({ models: [] }))
    expect(bodies).toHaveLength(0)
    expect(activeMessages()[1]).toMatchObject({ status: 'error', error: { title: 'Not sent' } })
  })

  it('stops mid-stream and keeps the partial text', async () => {
    mockFetch({
      '/api/ps': () => jsonResponse({ models: [] }),
      '/api/chat': (init) => ndjsonResponse([chunk('Once upon')], { signal: init?.signal, hang: true }),
    })
    const p = state().send('Tell a long story', ctx())
    await new Promise((r) => setTimeout(r, 120))
    expect(state().busyId).not.toBeNull()
    state().stop()
    await p
    expect(activeMessages()[1]).toMatchObject({ status: 'stopped', content: 'Once upon' })
    expect(state().busyId).toBeNull()
  })

  it('regenerates the last reply in place', async () => {
    const bodies = scriptOllama(['first answer', 'second answer'])
    await state().send('Question', ctx())
    await state().regenerate(ctx())
    expect(activeMessages().map((m) => m.content)).toEqual(['Question', 'second answer'])
    expect(bodies[1].messages).toEqual([{ role: 'user', content: 'Question' }])
    expect(await repo.getMessages(state().activeId!)).toHaveLength(2)
  })

  it('edits a user message, drops later turns and resends', async () => {
    const bodies = scriptOllama(['a1', 'a2', 'edited answer'])
    await state().send('Q1', ctx())
    await state().send('Q2', ctx())
    const q1 = activeMessages()[0]
    await state().editAndResend(q1.id, 'Q1 (fixed)', ctx())
    const msgs = activeMessages()
    expect(msgs.map((m) => m.content)).toEqual(['Q1 (fixed)', 'edited answer'])
    expect(msgs[0].editedAt).toBeTypeOf('number')
    expect(bodies[2].messages).toEqual([{ role: 'user', content: 'Q1 (fixed)' }])
    expect((await repo.getMessages(state().activeId!)).map((m) => m.content)).toEqual(['Q1 (fixed)', 'edited answer'])
  })

  it('generates an AI title after the first exchange when enabled', async () => {
    const bodies = scriptOllama(['React is a UI library.'])
    await state().send('what is react', ctx({ autoTitle: true }))
    await new Promise((r) => setTimeout(r, 20))
    expect(state().conversations[0]).toMatchObject({ title: 'React Basics Explained', titleSource: 'ai' })
    expect(bodies[1]).toMatchObject({ model: 'gemma4:e4b', stream: false, think: false })
  })

  it('never overwrites a user-chosen title', async () => {
    scriptOllama(['answer'])
    const p = state().send('question', ctx({ autoTitle: true }))
    await new Promise((r) => setTimeout(r, 0))
    state().renameChat(state().activeId!, 'My title')
    await p
    await new Promise((r) => setTimeout(r, 20))
    expect(state().conversations[0]).toMatchObject({ title: 'My title', titleSource: 'user' })
  })

  it('pins, renames and deletes conversations', async () => {
    scriptOllama(['a', 'b'])
    await state().send('one', ctx())
    const first = state().activeId!
    state().newChat()
    await state().send('two', ctx())
    state().togglePin(first)
    state().renameChat(first, '  Renamed   chat ')
    expect(state().conversations.find((c) => c.id === first)).toMatchObject({ pinned: true, title: 'Renamed chat' })
    await state().deleteChat(first)
    expect(state().conversations).toHaveLength(1)
    expect(await repo.getMessages(first)).toEqual([])
  })

  it('shows a loading indicator when the model is not in memory', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    mockFetch({
      '/api/ps': () => jsonResponse({ models: [] }),
      '/api/chat': async () => {
        await gate
        return ndjsonResponse([chunk('hi'), doneChunk()])
      },
    })
    const p = state().send('hello', ctx())
    await new Promise((r) => setTimeout(r, 20))
    expect(state().loadingModel).toBe('gemma4:e4b')
    release()
    await p
    expect(state().loadingModel).toBeNull()
  })

  it('ignores a send while another generation is running', async () => {
    let calls = 0
    mockFetch({
      '/api/ps': () => jsonResponse({ models: [] }),
      '/api/chat': async () => {
        calls++
        await new Promise((r) => setTimeout(r, 10))
        return ndjsonResponse([chunk('ok'), doneChunk()])
      },
    })
    const first = state().send('one', ctx())
    await new Promise((r) => setTimeout(r, 0))
    await state().send('two', ctx())
    await first
    expect(calls).toBe(1)
    expect(activeMessages()).toHaveLength(2)
  })
})

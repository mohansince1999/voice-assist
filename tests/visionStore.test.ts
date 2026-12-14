import { beforeEach, describe, expect, it } from 'vitest'
import type { ModelInfo } from '../src/lib/ollama/types'
import { routeRequest, type RoutingMode } from '../src/lib/router/modelRouter'
import * as repo from '../src/lib/storage/conversations'
import { getDb } from '../src/lib/storage/db'
import { useChatStore, type GenerationContext } from '../src/store/chatStore'
import { chunk, doneChunk, fakeImage, fakeImageBase64, jsonResponse, mockFetch, ndjsonResponse } from './helpers'

const gemma: ModelInfo = { name: 'gemma4:e4b', sizeBytes: 1, capabilities: ['completion', 'vision', 'thinking'] }
const translate: ModelInfo = { name: 'translategemma:latest', sizeBytes: 1, capabilities: ['completion', 'vision'] }
const textOnly: ModelInfo = { name: 'llama-text:8b', sizeBytes: 1, capabilities: ['completion'] }

const ctx = (models: ModelInfo[] = [gemma, translate], selected = 'gemma4:e4b', mode: RoutingMode = 'auto'): GenerationContext => ({
  baseUrl: 'http://localhost:11434',
  thinking: false,
  keepAlive: '10m',
  autoTitle: false,
  route: (text, o) => routeRequest({ text, ...o, models, selectedModel: selected, mode }),
})

type Body = { model: string; messages: Array<{ role: string; content: string; images?: string[] }>; think?: boolean }

function scriptOllama(replies: string[]) {
  const bodies: Body[] = []
  let n = 0
  mockFetch({
    '/api/ps': () => jsonResponse({ models: [] }),
    '/api/chat': (init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return ndjsonResponse([chunk(replies[n++] ?? 'ok'), doneChunk()])
    },
  })
  return bodies
}

const state = () => useChatStore.getState()
const active = () => state().messages[state().activeId!] ?? []

describe('chat store with images', () => {
  beforeEach(() => useChatStore.setState({ conversations: [], messages: {}, activeId: null, busyId: null, loadingModel: null, storageError: null }))

  it('sends images as base64, stores them in IndexedDB, and keeps them in later context', async () => {
    const bodies = scriptOllama(['A red square.', 'Red.'])
    await state().send('What is this?', ctx(), [fakeImage('img1')])
    await state().send('What colour exactly?', ctx())

    expect(bodies[0].messages).toEqual([{ role: 'user', content: 'What is this?', images: [fakeImageBase64()] }])
    expect(bodies[1].messages[0].images).toEqual([fakeImageBase64()]) // earlier image stays in context
    expect(bodies[1].messages[2]).toEqual({ role: 'user', content: 'What colour exactly?' })

    const user = active()[0]
    expect(user.attachments).toEqual([{ id: 'img1', name: 'img1.png', mimeType: 'image/png', size: 16, width: 10, height: 10 }])
    const stored = await (await getDb()).get('attachments', 'img1')
    expect(stored).toMatchObject({ conversationId: state().activeId, messageId: user.id, mimeType: 'image/png' })
    expect((await repo.getMessages(state().activeId!))[0].attachments).toHaveLength(1)
  })

  it('allows an image without text and titles the chat after the file', async () => {
    const bodies = scriptOllama(['A photo.'])
    await state().send('', ctx(), [fakeImage('holiday')])
    expect(bodies[0].messages[0]).toMatchObject({ content: 'Describe this image.', images: [fakeImageBase64()] })
    expect(state().conversations[0].title).toBe('holiday.png')
  })

  it('routes image questions away from a text-only selected model', async () => {
    const bodies = scriptOllama(['Looks like a cat.'])
    await state().send('What is it?', ctx([textOnly, gemma], 'llama-text:8b'), [fakeImage('x')])
    expect(bodies[0].model).toBe('gemma4:e4b')
    expect(active()[1].routeNote).toMatch(/text-only/)
  })

  it('never sends images to a text-only model (blocked, no request)', async () => {
    const bodies = scriptOllama([])
    await state().send('What is it?', ctx([textOnly], 'llama-text:8b'), [fakeImage('x')])
    expect(bodies).toHaveLength(0)
    expect(active()[1]).toMatchObject({ status: 'error', error: { title: 'Not sent' } })
  })

  it('strips earlier images when a later turn goes to a text-only model', async () => {
    const bodies = scriptOllama(['A cat.', 'Cats are mammals.'])
    await state().send('What is it?', ctx([gemma, textOnly]), [fakeImage('x')])
    await state().send('Tell me more', ctx([gemma, textOnly], 'llama-text:8b', 'manual'))
    expect(bodies[1].model).toBe('llama-text:8b')
    expect(bodies[1].messages[0]).toEqual({ role: 'user', content: '(The user shared an image that you cannot see.)\n\nWhat is it?' })
    expect(active()[3].routeNote).toBeUndefined()
  })

  it('translates image text in two steps: OCR with gemma4, then TranslateGemma', async () => {
    const bodies = scriptOllama(['கடை ஞாயிற்றுக்கிழமை மூடப்படும்', 'The shop will be closed on Sunday.'])
    await state().send('Translate the text in this image into English', ctx(), [fakeImage('sign')])

    expect(bodies).toHaveLength(2)
    expect(bodies[0]).toMatchObject({ model: 'gemma4:e4b', think: false })
    expect(bodies[0].messages[0].content).toMatch(/Extract all text/)
    expect(bodies[0].messages[0].images).toEqual([fakeImageBase64()])
    expect(bodies[1].model).toBe('translategemma:latest')
    expect(bodies[1].messages).toHaveLength(1)
    expect(bodies[1].messages[0].images).toBeUndefined()
    expect(bodies[1].messages[0].content).toContain('Tamil (ta) to English (en) translator')
    expect(bodies[1].messages[0].content).toContain('கடை ஞாயிற்றுக்கிழமை மூடப்படும்')

    const reply = active()[1]
    expect(reply).toMatchObject({
      status: 'done',
      content: 'The shop will be closed on Sunday.',
      model: 'translategemma:latest',
      intent: 'translate',
      extracted: { text: 'கடை ஞாயிற்றுக்கிழமை மூடப்படும்', model: 'gemma4:e4b', done: true },
    })
    expect(reply.phase).toBeUndefined()
    expect(reply.routeNote).toMatch(/gemma4:e4b reads the text, then translategemma:latest/)
  })

  it('reports when the image has no text, without calling the translator', async () => {
    const bodies = scriptOllama(['NO_TEXT'])
    await state().send('Translate to Tamil', ctx(), [fakeImage('photo')])
    expect(bodies).toHaveLength(1)
    expect(active()[1]).toMatchObject({ status: 'error', error: { title: 'No text found' } })
  })

  it('skips translation when the text is already in the target language', async () => {
    const bodies = scriptOllama(['Shop closed on Sunday'])
    await state().send('Translate to English', ctx(), [fakeImage('sign')])
    expect(bodies).toHaveLength(1)
    expect(active()[1]).toMatchObject({ status: 'done', content: 'The text is already in English.' })
  })

  it('deleting a conversation removes its images', async () => {
    scriptOllama(['ok'])
    await state().send('hi', ctx(), [fakeImage('gone')])
    await state().deleteChat(state().activeId!)
    expect(await (await getDb()).get('attachments', 'gone')).toBeUndefined()
  })

  it('edit and resend keeps the images', async () => {
    const bodies = scriptOllama(['first', 'second'])
    await state().send('What is it?', ctx(), [fakeImage('keep')])
    await state().editAndResend(active()[0].id, 'What colour is it?', ctx())
    expect(bodies[1].messages).toEqual([{ role: 'user', content: 'What colour is it?', images: [fakeImageBase64()] }])
  })
})

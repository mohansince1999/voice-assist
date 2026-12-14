import { describe, expect, it } from 'vitest'
import { toOllamaHistory } from '../src/lib/chat/history'
import type { ChatMessage } from '../src/lib/chat/types'
import type { ModelInfo } from '../src/lib/ollama/types'
import { detectIntent, parseImageTranslationRequest } from '../src/lib/router/intents'
import { routeRequest, type RouteInput } from '../src/lib/router/modelRouter'

const gemma: ModelInfo = { name: 'gemma4:e4b', sizeBytes: 1, capabilities: ['completion', 'vision', 'thinking'] }
const translate: ModelInfo = { name: 'translategemma:latest', sizeBytes: 1, capabilities: ['completion', 'vision'] }
const textOnly: ModelInfo = { name: 'llama-text:8b', sizeBytes: 1, capabilities: ['completion'] }

const route = (text: string, over: Partial<RouteInput> = {}) =>
  routeRequest({ text, hasImages: true, models: [gemma, translate], selectedModel: 'gemma4:e4b', mode: 'auto', ...over })

describe('parseImageTranslationRequest', () => {
  it.each([
    ['Translate to Tamil', 'ta', undefined],
    ['Translate the text in this image into English', 'en', undefined],
    ['translate this image to tamil.', 'ta', undefined],
    ['Translate from Tamil to English', 'en', 'ta'],
    ['தமிழில் மொழிபெயர்', 'ta', undefined],
    ['ஆங்கிலத்தில் மொழிபெயர்க்கவும்', 'en', undefined],
  ])('%s', (text, target, source) => {
    const r = parseImageTranslationRequest(text)
    expect(r?.target.code).toBe(target)
    expect(r?.source?.code).toBe(source)
  })

  it.each(['What does this sign say?', 'Translate to Klingon', 'translate from English to English', 'Describe this image'])('rejects: %s', (t) => {
    expect(parseImageTranslationRequest(t)).toBeNull()
  })

  it('drives intent only when images are attached', () => {
    expect(detectIntent('Translate to Tamil', { hasImages: true })).toBe('translate')
    expect(detectIntent('What is in this picture?', { hasImages: true })).toBe('vision')
    expect(detectIntent('Translate to Tamil')).toBe('chat') // no text to translate, no image
  })
})

describe('routeRequest with images', () => {
  it('keeps image questions on a vision-capable selected model', () => {
    const r = route('What is in this picture?')
    expect(r).toMatchObject({ intent: 'vision', rerouted: false, model: { name: 'gemma4:e4b' } })
  })

  it('moves image questions off a text-only model, and says why', () => {
    const r = route('What is this?', { models: [textOnly, gemma], selectedModel: 'llama-text:8b' })
    expect(r.model?.name).toBe('gemma4:e4b')
    expect(r.rerouted).toBe(true)
    expect(r.reason).toMatch(/text-only/)
  })

  it('moves image questions off TranslateGemma to a general vision model', () => {
    expect(route('Describe this', { selectedModel: 'translategemma:latest' }).model?.name).toBe('gemma4:e4b')
  })

  it('blocks images when no model has vision', () => {
    const r = route('What is this?', { models: [textOnly], selectedModel: 'llama-text:8b' })
    expect(r.blocked).toMatch(/can read images/)
    expect(r.model).toBeNull()
  })

  it('plans a two-step image translation: vision model reads, translator translates', () => {
    const r = route('Translate the text in this image into English')
    expect(r.intent).toBe('translate')
    expect(r.model?.name).toBe('translategemma:latest')
    expect(r.imageTranslation?.extractModel.name).toBe('gemma4:e4b')
    expect(r.imageTranslation?.target.code).toBe('en')
    expect(r.reason).toBe('gemma4:e4b reads the text, then translategemma:latest translates it to English.')
    expect(r.translation).toBeUndefined()
  })

  it('uses the vision model for both steps when no translator is installed', () => {
    const r = route('Translate to Tamil', { models: [gemma] })
    expect(r.model?.name).toBe('gemma4:e4b')
    expect(r.imageTranslation?.extractModel.name).toBe('gemma4:e4b')
  })

  it('manual mode sends images to the selected model only if it has vision', () => {
    const manual = route('Translate to Tamil', { mode: 'manual' })
    expect(manual.model?.name).toBe('gemma4:e4b')
    expect(manual.imageTranslation).toBeUndefined()
    expect(route('hi', { mode: 'manual', models: [textOnly, gemma], selectedModel: 'llama-text:8b' }).blocked).toMatch(/text-only/)
  })

  it('warns when earlier images are invisible to the chosen model', () => {
    const r = routeRequest({ text: 'and the colour?', historyHasImages: true, models: [textOnly], selectedModel: 'llama-text:8b', mode: 'auto' })
    expect(r.reason).toMatch(/Earlier images in this chat are not visible to llama-text:8b/)
  })
})

describe('toOllamaHistory with images', () => {
  const att = { id: 'a1', name: 'a.png', mimeType: 'image/png', size: 1, width: 1, height: 1 }
  const msgs: ChatMessage[] = [
    { id: 'u1', conversationId: 'c', role: 'user', content: '', createdAt: 1, status: 'done', attachments: [att] },
    { id: 'r1', conversationId: 'c', role: 'assistant', content: 'A cat.', createdAt: 2, status: 'done' },
    { id: 'u2', conversationId: 'c', role: 'user', content: 'What colour?', createdAt: 3, status: 'done' },
  ]

  it('attaches base64 images for vision models and fills an empty prompt', () => {
    expect(toOllamaHistory(msgs, new Map([['u1', ['QUJD']]]))).toEqual([
      { role: 'user', content: 'Describe this image.', images: ['QUJD'] },
      { role: 'assistant', content: 'A cat.' },
      { role: 'user', content: 'What colour?' },
    ])
  })

  it('tells text-only models an image was shared instead of sending it', () => {
    expect(toOllamaHistory(msgs)[0]).toEqual({ role: 'user', content: '(The user shared an image that you cannot see.)' })
  })
})

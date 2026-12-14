import { describe, expect, it } from 'vitest'
import { detectIntent, parseTranslationRequest } from '../src/lib/router/intents'
import { routeRequest, type RouteInput } from '../src/lib/router/modelRouter'
import { buildTranslatePrompt } from '../src/lib/router/translatePrompt'
import type { ModelInfo } from '../src/lib/ollama/types'

const gemma: ModelInfo = { name: 'gemma4:e4b', sizeBytes: 1, capabilities: ['completion', 'vision', 'audio', 'tools', 'thinking'] }
const translate: ModelInfo = { name: 'translategemma:latest', sizeBytes: 1, capabilities: ['completion', 'vision'] }
const textOnly: ModelInfo = { name: 'llama-text:8b', sizeBytes: 1, capabilities: ['completion'] }
const coder: ModelInfo = { name: 'qwen-coder:7b', sizeBytes: 1, capabilities: ['completion'] }

const route = (text: string, over: Partial<RouteInput> = {}) =>
  routeRequest({ text, models: [gemma, translate], selectedModel: 'gemma4:e4b', mode: 'auto', ...over })

describe('parseTranslationRequest', () => {
  it.each([
    ['Translate to Tamil: Good morning', 'Good morning', 'en', 'ta'],
    ['translate into French - See you tomorrow', 'See you tomorrow', 'en', 'fr'],
    ['Please translate from English to Hindi: How are you?', 'How are you?', 'en', 'hi'],
    ["Translate 'thank you very much' to Tamil", 'thank you very much', 'en', 'ta'],
    ['translate this: வணக்கம், எப்படி இருக்கீங்க?', 'வணக்கம், எப்படி இருக்கீங்க?', 'ta', 'en'],
    ['ஆங்கிலத்தில் மொழிபெயர்க்கவும்: நன்றி', 'நன்றி', 'ta', 'en'],
    ['Translate: Where is the station?', 'Where is the station?', 'en', 'ta'],
  ])('%s', (input, text, source, target) => {
    const r = parseTranslationRequest(input)
    expect(r).not.toBeNull()
    expect(r!.text).toBe(text)
    expect(r!.source.code).toBe(source)
    expect(r!.target.code).toBe(target)
  })

  it.each([
    'How do I translate a React app into multiple languages?',
    'translate the coordinates to pixels',
    'What does "translate" mean?',
    'Translate to Tamil:',
    'Translate to English: hello', // source == target
  ])('is not a translation request: %s', (input) => {
    expect(parseTranslationRequest(input)).toBeNull()
  })
})

describe('detectIntent', () => {
  it('classifies requests', () => {
    expect(detectIntent('Translate to Tamil: hi')).toBe('translate')
    expect(detectIntent('Why does this throw TypeError: x is undefined?')).toBe('code')
    expect(detectIntent('Write a Python function that reverses a list')).toBe('code')
    expect(detectIntent('```js\nconsole.log(1)\n```')).toBe('code')
    expect(detectIntent('What is the return policy for imported goods?')).toBe('chat')
    expect(detectIntent('How did she react to the news?')).toBe('chat')
    expect(detectIntent('describe this', { hasImages: true })).toBe('vision')
  })
})

describe('routeRequest', () => {
  it('keeps general chat on the selected model', () => {
    const r = route('Tell me a joke')
    expect(r.model?.name).toBe('gemma4:e4b')
    expect(r.rerouted).toBe(false)
    expect(r.translation).toBeUndefined()
  })

  it('routes translation to TranslateGemma and says so', () => {
    const r = route('Translate to Tamil: Good night')
    expect(r.model?.name).toBe('translategemma:latest')
    expect(r.rerouted).toBe(true)
    expect(r.reason).toMatch(/English → Tamil/)
    expect(r.translation?.text).toBe('Good night')
  })

  it('falls back to the general model when no translator is installed', () => {
    const r = route('Translate to Tamil: Good night', { models: [gemma] })
    expect(r.model?.name).toBe('gemma4:e4b')
    expect(r.rerouted).toBe(false)
    expect(r.reason).toMatch(/No translation model/)
    expect(r.translation).toBeUndefined()
  })

  it('respects manual mode and per-message override', () => {
    expect(route('Translate to Tamil: hi', { mode: 'manual' }).model?.name).toBe('gemma4:e4b')
    expect(route('Translate to Tamil: hi', { forceSelected: true }).model?.name).toBe('gemma4:e4b')
  })

  it('moves plain chat off a translation-only model (auto mode)', () => {
    const r = route('Tell me a joke', { selectedModel: 'translategemma:latest' })
    expect(r.model?.name).toBe('gemma4:e4b')
    expect(r.rerouted).toBe(true)
  })

  it('uses the TranslateGemma prompt when the translator is selected manually', () => {
    const r = route('Translate to Tamil: hi', { selectedModel: 'translategemma:latest', mode: 'manual' })
    expect(r.translation?.target.code).toBe('ta')
  })

  it('routes code to a dedicated code model only if installed', () => {
    expect(route('Fix this python function').model?.name).toBe('gemma4:e4b')
    const r = route('Fix this python function', { models: [gemma, translate, coder] })
    expect(r.model?.name).toBe('qwen-coder:7b')
    expect(r.rerouted).toBe(true)
  })

  it('never sends images to a text-only model', () => {
    const blocked = route('what is this?', { hasImages: true, models: [textOnly], selectedModel: 'llama-text:8b' })
    expect(blocked.blocked).toBeTruthy()
    expect(blocked.model).toBeNull()

    const manual = route('what is this?', { hasImages: true, models: [textOnly, gemma], selectedModel: 'llama-text:8b', mode: 'manual' })
    expect(manual.blocked).toMatch(/text-only/)

    const rerouted = route('what is this?', { hasImages: true, models: [textOnly, translate, gemma], selectedModel: 'llama-text:8b' })
    expect(rerouted.model?.name).toBe('gemma4:e4b') // prefers a general vision model over the translator
    expect(rerouted.rerouted).toBe(true)
  })

  it('blocks when nothing can chat', () => {
    expect(route('hi', { models: [] }).blocked).toBeTruthy()
  })
})

describe('buildTranslatePrompt', () => {
  it('uses the TranslateGemma instruction format', () => {
    const p = buildTranslatePrompt(parseTranslationRequest('Translate to Tamil: Good morning')!)
    expect(p).toContain('professional English (en) to Tamil (ta) translator')
    expect(p.endsWith('\n\n\nGood morning')).toBe(true)
  })
})

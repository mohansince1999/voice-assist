import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VOICE_SETTINGS, sanitizeVoiceSettings } from '../src/lib/voice/types'
import { jsonResponse, mockFetch } from './helpers'

const recorder = vi.hoisted(() => ({
  startRecording: vi.fn(),
  toWav16k: vi.fn(),
}))
vi.mock('../src/lib/voice/audio/recorder', async (orig) => ({ ...(await orig<typeof import('../src/lib/voice/audio/recorder')>()), ...recorder }))

const { cleanTranscript, createOllamaSttEngine, TRANSCRIBE_PROMPTS } = await import('../src/lib/voice/stt/ollamaAudio')
const { createWebSpeechEngine } = await import('../src/lib/voice/stt/webSpeech')
const { createSttEngine } = await import('../src/lib/voice/stt')

describe('cleanTranscript', () => {
  it('strips labels and quotes, maps the no-speech marker to empty', () => {
    expect(cleanTranscript('Transcription: "Hello there"')).toBe('Hello there')
    expect(cleanTranscript('NO_SPEECH')).toBe('')
    expect(cleanTranscript('  `NO_SPEECH.` ')).toBe('')
    expect(cleanTranscript('வணக்கம்')).toBe('வணக்கம்')
  })
})

describe('Ollama speech-to-text engine', () => {
  beforeEach(() => {
    recorder.startRecording.mockResolvedValue({ stop: vi.fn().mockResolvedValue(new Blob(['x'])), cancel: vi.fn() })
    recorder.toWav16k.mockResolvedValue({ wav: new Uint8Array([82, 73, 70, 70]).buffer, seconds: 2, level: 0.1 })
  })

  it('records, converts to WAV and asks the audio model to transcribe in the chosen language', async () => {
    let body: Record<string, unknown> = {}
    mockFetch({
      '/api/chat': (init) => {
        body = JSON.parse(String(init?.body))
        return jsonResponse({ model: 'gemma4:e4b', created_at: '', done: true, message: { role: 'assistant', content: 'இன்று வானிலை எப்படி?' } })
      },
    })
    const engine = createOllamaSttEngine({ baseUrl: 'http://localhost:11434', model: 'gemma4:e4b', keepAlive: '10m' })
    expect(engine.privacy).toBe('local')
    const phases: string[] = []
    const session = await engine.start('ta', { onPhase: (p) => phases.push(p) })
    expect(await session.stop()).toBe('இன்று வானிலை எப்படி?')
    expect(phases).toEqual(['listening', 'transcribing'])
    expect(body).toMatchObject({ model: 'gemma4:e4b', think: false, stream: false })
    const msg = (body.messages as Array<{ content: string; images: string[] }>)[0]
    expect(msg.content).toBe(TRANSCRIBE_PROMPTS.ta)
    expect(msg.images).toEqual(['UklGRg=='])
  })

  it('skips the model call for silence', async () => {
    recorder.toWav16k.mockResolvedValue({ wav: new ArrayBuffer(4), seconds: 2, level: 0.0001 })
    const fetchMock = mockFetch({})
    const session = await createOllamaSttEngine({ baseUrl: 'http://x', model: 'm', keepAlive: '1m' }).start('en', {})
    expect(await session.stop()).toBe('')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses to start without an audio model', async () => {
    await expect(createOllamaSttEngine({ baseUrl: 'http://x', model: null, keepAlive: '1m' }).start('en', {})).rejects.toThrow(/No installed Ollama model/)
    expect(recorder.startRecording).not.toHaveBeenCalled()
  })
})

/** Fake browser SpeechRecognition driven by the test. */
class FakeRecognition {
  static instance: FakeRecognition
  static availability = 'downloadable'
  static available = vi.fn(async () => FakeRecognition.availability)
  lang = ''
  continuous = false
  interimResults = false
  processLocally = false
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeRecognition.instance = this
  }
  start() {}
  stop() {
    this.onend?.()
  }
  abort() {
    this.onend?.()
  }
  emit(results: Array<[string, boolean]>, resultIndex = 0) {
    this.onresult?.({ resultIndex, results: results.map(([t, isFinal]) => ({ isFinal, 0: { transcript: t } })) })
  }
}

describe('Browser speech recognition engine', () => {
  beforeEach(() => vi.stubGlobal('SpeechRecognition', FakeRecognition))

  it('streams interim text and returns the final transcript', async () => {
    const interim: string[] = []
    const session = await createWebSpeechEngine({ onDevice: false, privacy: 'cloud' }).start('ta', { onInterim: (t) => interim.push(t) })
    const r = FakeRecognition.instance
    expect(r).toMatchObject({ lang: 'ta-IN', continuous: true, interimResults: true, processLocally: false })
    r.emit([['வணக்கம்', false]])
    r.emit([['வணக்கம் ', true], ['நண்பா', false]])
    expect(interim).toEqual(['வணக்கம்', 'வணக்கம் நண்பா'])
    expect(await session.stop()).toBe('வணக்கம் நண்பா')
  })

  it('explains network errors (cloud recognition offline)', async () => {
    const session = await createWebSpeechEngine({ onDevice: false, privacy: 'cloud' }).start('en', {})
    FakeRecognition.instance.onerror?.({ error: 'network' })
    await expect(session.stop()).rejects.toThrow(/needs an internet connection/)
  })

  it('requires consent before using cloud recognition', async () => {
    FakeRecognition.availability = 'downloadable'
    const ctx = { baseUrl: 'http://x', keepAlive: '1m', models: [] }
    const base = { ...DEFAULT_VOICE_SETTINGS, sttEngine: 'webspeech' as const }
    await expect(createSttEngine(base, 'en', ctx)).rejects.toThrow(/send your audio/)
    expect((await createSttEngine({ ...base, webSpeechAllowed: true }, 'en', ctx)).privacy).toBe('cloud')

    FakeRecognition.availability = 'available'
    const onDevice = await createSttEngine(base, 'en', ctx)
    expect(onDevice.privacy).toBe('on-device')
    await onDevice.start('en', {})
    expect(FakeRecognition.instance.processLocally).toBe(true)
  })

  it('defaults to the local Ollama engine with the first audio model', async () => {
    const engine = await createSttEngine(DEFAULT_VOICE_SETTINGS, 'en', {
      baseUrl: 'http://x',
      keepAlive: '1m',
      models: [
        { name: 'translategemma:latest', sizeBytes: 1, capabilities: ['completion', 'vision'] },
        { name: 'gemma4:e4b', sizeBytes: 1, capabilities: ['completion', 'audio'] },
      ],
    })
    expect(engine).toMatchObject({ id: 'ollama', privacy: 'local', label: 'Local · gemma4:e4b' })
  })
})

describe('voice settings', () => {
  it('sanitises stored values', () => {
    expect(sanitizeVoiceSettings({ sttEngine: 'whisper', ttsRate: 9, sttLanguage: 'fr', webSpeechAllowed: 'yes' })).toEqual({ ...DEFAULT_VOICE_SETTINGS, ttsRate: 2 })
    expect(sanitizeVoiceSettings({ sttLanguage: 'tanglish', ttsVoiceTa: 'x' })).toMatchObject({ sttLanguage: 'tanglish', ttsVoiceTa: 'x' })
  })
})

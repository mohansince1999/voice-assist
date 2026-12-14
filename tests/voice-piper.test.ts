import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { idsToPhonemes, mergeVowelClusters, parsePhonemizerOutput, phonemesToIds, splitPhonemes, type PiperConfig } from '../src/lib/voice/tts/piper/ids'
import { PiperEngine, piperSpeakers, shouldUsePiper } from '../src/lib/voice/tts/piper/engine'
import type { WorkerRequest, WorkerResponse } from '../src/lib/voice/tts/piper/piper.worker'
import { SpeechPlayer, type ExternalVoice } from '../src/lib/voice/tts/player'
import { jsonResponse, mockFetch } from './helpers'

// A slice of the real ta_IN-google-medium id map (Piper 1.5).
const ID_MAP: Record<string, number[]> = { _: [0], '^': [1], $: [2], ' ': [3], a: [14], t: [32], m: [25], ɪ: [74], ʊ: [100], 'ː': [122], aɪ: [161], '.': [10] }
const CONFIG: PiperConfig = {
  audio: { sample_rate: 22050 },
  espeak: { voice: 'ta' },
  inference: { noise_scale: 0.5, length_scale: 1, noise_w: 0.333 },
  phoneme_id_map: ID_MAP,
  num_speakers: 3,
  speaker_id_map: { taf_1: 0, tam_2: 1, taf_3: 2 },
  vowel_clusters: [
    ['a', 'ɪ'],
    ['a', 'ʊ'],
  ],
  language: { code: 'ta_IN' },
}

describe('Piper phonemes', () => {
  it('drops language flags and splits into NFD code points', () => {
    expect(splitPhonemes('(en)ta(ta)ː')).toEqual(['t', 'a', 'ː'])
    // é composed → e + combining acute
    expect(splitPhonemes('é')).toEqual(['e', '́'])
  })

  it('merges vowel clusters, keeping other phonemes', () => {
    expect(mergeVowelClusters(['m', 'a', 'ɪ', 't', 'a'], CONFIG.vowel_clusters)).toEqual(['m', 'aɪ', 't', 'a'])
    expect(mergeVowelClusters(['a', 'ɪ'], [])).toEqual(['a', 'ɪ'])
  })

  it('frames ids as ^ _ (id _)* $ and skips unknown phonemes', () => {
    expect(phonemesToIds(['m', 'aɪ', 'x'], ID_MAP)).toEqual({ ids: [1, 0, 25, 0, 161, 0, 2], missing: ['x'] })
  })

  it('decodes classic phonemizer ids and re-applies the clusters', () => {
    // piper-phonemize emits ^ _ m _ a _ ɪ _ $ (classic map, no diphthong ids)
    expect(idsToPhonemes([1, 0, 25, 0, 14, 0, 74, 0, 2], ID_MAP)).toEqual(['m', 'a', 'ɪ'])
    const out = parsePhonemizerOutput(['not json', JSON.stringify({ phoneme_ids: [1, 0, 25, 0, 14, 0, 74, 0, 2] }), JSON.stringify({ phonemes: 'ta.' })], CONFIG)
    expect(out).toEqual([
      ['m', 'aɪ'],
      ['t', 'a', '.'],
    ])
    expect(phonemesToIds(out[0], ID_MAP).ids).toEqual([1, 0, 25, 0, 161, 0, 2])
  })

  it('labels speakers from the voice config', () => {
    expect(piperSpeakers(CONFIG).map((s) => s.label)).toEqual(['1 · female (taf_1)', '2 · male (tam_2)', '3 · female (taf_3)'])
    expect(piperSpeakers(null)).toEqual([])
  })

  it('uses Piper for Tamil only when installed and not overridden', () => {
    expect(shouldUsePiper('ta', null, 'available')).toBe(true)
    expect(shouldUsePiper('ta', 'piper', 'ready')).toBe(true)
    expect(shouldUsePiper('ta', 'some-browser-voice', 'ready')).toBe(false)
    expect(shouldUsePiper('ta', null, 'missing')).toBe(false)
    expect(shouldUsePiper('ta', null, 'error')).toBe(false)
    expect(shouldUsePiper('en', null, 'ready')).toBe(false)
  })
})

/** In-process stand-in for the Piper worker. */
class FakeWorker {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  requests: WorkerRequest[] = []
  terminate = vi.fn()
  fail = false
  postMessage(req: WorkerRequest) {
    this.requests.push(req)
    queueMicrotask(() => {
      const reply: WorkerResponse = this.fail
        ? { type: 'error', id: req.id, message: 'model broken' }
        : req.type === 'preload'
          ? { type: 'ready', id: req.id, loadMs: 1 }
          : { type: 'audio', id: req.id, samples: new Float32Array(req.text.length), sampleRate: 22050, missing: [] }
      this.onmessage?.({ data: reply } as MessageEvent<WorkerResponse>)
    })
  }
}

describe('PiperEngine', () => {
  let worker: FakeWorker
  const engine = () => new PiperEngine('ta_IN-google-medium', () => (worker = new FakeWorker()) as unknown as Worker)
  afterEach(() => vi.restoreAllMocks())

  it('detects the installed voice from its config and ignores SPA fallbacks', async () => {
    mockFetch({ '/voices/piper/ta_IN-google-medium.onnx.json': () => jsonResponse(CONFIG) })
    const e = engine()
    expect(await e.detect()).toBe('available')
    expect(e.config?.num_speakers).toBe(3)

    vi.restoreAllMocks()
    mockFetch({ '/voices/piper/ta_IN-google-medium.onnx.json': () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }) })
    expect(await engine().detect()).toBe('missing')
    vi.restoreAllMocks()
    mockFetch({})
    expect(await engine().detect()).toBe('missing')
  })

  it('preloads once, synthesises with speaker and speed, and caches sentences', async () => {
    mockFetch({ '/voices/piper/ta_IN-google-medium.onnx.json': () => jsonResponse(CONFIG) })
    const e = engine()
    const seen: string[] = []
    e.subscribe(() => seen.push(e.status))
    const a = await e.synthesize('வணக்கம்', { speaker: 2, rate: 2 })
    expect(a.sampleRate).toBe(22050)
    expect(seen).toEqual(['available', 'loading', 'ready'])
    const synth = worker.requests.find((r) => r.type === 'synthesize')!
    expect(synth).toMatchObject({ text: 'வணக்கம்', speaker: 2, lengthScale: 0.5, voice: 'ta_IN-google-medium' })
    expect(synth.base).toMatch(/\/voices\/piper\/$/)
    await e.synthesize('வணக்கம்', { speaker: 2, rate: 2 })
    expect(worker.requests.filter((r) => r.type === 'synthesize')).toHaveLength(1)
  })

  it('reports engine errors', async () => {
    mockFetch({ '/voices/piper/ta_IN-google-medium.onnx.json': () => jsonResponse(CONFIG) })
    const e = new PiperEngine('ta_IN-google-medium', () => {
      worker = new FakeWorker()
      worker.fail = true
      return worker as unknown as Worker
    })
    await expect(e.preload()).rejects.toThrow('model broken')
    expect(e.status).toBe('error')
    expect(e.error).toBe('model broken')
  })

  it('fails pending requests when the worker cannot start', async () => {
    mockFetch({ '/voices/piper/ta_IN-google-medium.onnx.json': () => jsonResponse(CONFIG) })
    const e = new PiperEngine('ta_IN-google-medium', () => {
      worker = new FakeWorker()
      worker.postMessage = () => queueMicrotask(() => worker.onerror?.({ message: 'blocked by CSP', preventDefault() {} } as ErrorEvent))
      return worker as unknown as Worker
    })
    await expect(e.preload()).rejects.toThrow('blocked by CSP')
    expect(worker.terminate).toHaveBeenCalled()
  })
})

describe('SpeechPlayer with an external voice', () => {
  beforeEach(() =>
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string
        constructor(text: string) {
          this.text = text
        }
      },
    ),
  )

  function fakeVoice() {
    const calls: { text: string; rate: number; end: () => void; fail: (e: unknown) => void; cancelled: boolean }[] = []
    const prefetched: string[] = []
    const voice: ExternalVoice = {
      kind: 'external',
      lang: 'ta-IN',
      prefetch: (text) => prefetched.push(text),
      speak: (text, rate, cb) => {
        const call = { text, rate, end: cb.onEnd, fail: cb.onError, cancelled: false }
        calls.push(call)
        return () => (call.cancelled = true)
      },
    }
    return { voice, calls, prefetched }
  }
  const first = 'இது முதல் வாக்கியம், இதை நிதானமாகவும் தெளிவாகவும் ஒவ்வொரு சொல்லாகப் படிக்கவும்.'
  const second = 'இது இரண்டாவது வாக்கியம், இதுவும் படிக்கப்பட வேண்டும்.'
  const text = `${first} ${second}`

  it('speaks sentences in order and prepares the next one while speaking', () => {
    const { voice, calls, prefetched } = fakeVoice()
    const onEnd = vi.fn()
    const p = new SpeechPlayer(undefined)
    p.speak(text, { rate: 1.2, voiceFor: () => voice, onEnd })
    expect(calls.map((c) => [c.text, c.rate])).toEqual([[first, 1.2]])
    expect(prefetched).toContain(second)
    calls[0].end()
    calls[1].end()
    expect(onEnd).toHaveBeenCalledOnce()
    expect(p.state).toBe('idle')
  })

  it('cancels on pause and stop, and resumes the same sentence', () => {
    const { voice, calls } = fakeVoice()
    const p = new SpeechPlayer(undefined)
    p.speak(text, { rate: 1, voiceFor: () => voice })
    p.pause()
    expect(calls[0].cancelled).toBe(true)
    expect(p.state).toBe('paused')
    p.resume()
    expect(calls[1].text).toBe(first)
    p.stop()
    expect(calls[1].cancelled).toBe(true)
    expect(p.state).toBe('idle')
  })

  it('skips a sentence the engine fails on and reports it', () => {
    const { voice, calls } = fakeVoice()
    const onVoiceError = vi.fn()
    const p = new SpeechPlayer(undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    p.speak(text, { rate: 1, voiceFor: () => voice, onVoiceError })
    calls[0].fail(new Error('boom'))
    expect(onVoiceError).toHaveBeenCalledWith(expect.any(Error))
    expect(calls[1].text).toBe(second)
  })
})

describe('voice store routing', () => {
  it('reads Tamil sentences with Piper when it is installed, even without browser speech', async () => {
    const { getPiperEngine } = await import('../src/lib/voice/tts/piper/engine')
    const { useVoiceStore } = await import('../src/store/voiceStore')
    const { DEFAULT_VOICE_SETTINGS } = await import('../src/lib/voice/types')
    mockFetch({ '/voices/piper/ta_IN-google-medium.onnx.json': () => jsonResponse(CONFIG) })
    vi.stubGlobal('SpeechSynthesisUtterance', class {})
    const spoken: string[] = []
    const voice: ExternalVoice = {
      kind: 'external',
      lang: 'ta-IN',
      prefetch: () => {},
      speak: (text, _rate, cb) => {
        spoken.push(text)
        queueMicrotask(cb.onEnd)
        return () => {}
      },
    }
    const voiceFor = vi.spyOn(getPiperEngine(), 'voiceFor').mockReturnValue(voice)
    const onEnd = vi.fn()
    await useVoiceStore.getState().speak('m1', 'காலை வணக்கம், இன்று நீங்கள் எப்படி இருக்கிறீர்கள் என்று சொல்லுங்கள். Have a nice day.', { ...DEFAULT_VOICE_SETTINGS, piperSpeaker: 7 }, onEnd)
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalled())
    expect(voiceFor).toHaveBeenCalledWith(7)
    expect(spoken).toEqual(['காலை வணக்கம், இன்று நீங்கள் எப்படி இருக்கிறீர்கள் என்று சொல்லுங்கள்.'])
    // jsdom has no browser voices: the English sentence is skipped with a notice.
    expect(useVoiceStore.getState().notice).toMatch(/English/)
    expect(useVoiceStore.getState().piperStatus).toBe('available')
  })
})

describe('voice settings with Piper installed', () => {
  it('offers the bundled Tamil voice and its speakers', async () => {
    const { render, screen, fireEvent } = await import('@testing-library/react')
    const { createElement } = await import('react')
    const { VoiceSettingsSection } = await import('../src/components/settings/VoiceSettingsSection')
    const { useSettingsStore } = await import('../src/store/settingsStore')
    const { getPiperEngine } = await import('../src/lib/voice/tts/piper/engine')
    mockFetch({ '/voices/piper/ta_IN-google-medium.onnx.json': () => jsonResponse(CONFIG) })
    await getPiperEngine().detect()
    render(createElement(VoiceSettingsSection))
    expect(await screen.findByText('Offline Tamil voice (Piper)')).toBeInTheDocument()
    expect(screen.getByText(/installed, 3 speakers/)).toBeInTheDocument()
    const ta = screen.getByRole('combobox', { name: 'Tamil voice' })
    expect(ta).toHaveTextContent('Automatic (Piper, offline)')
    expect(ta).toHaveTextContent('Piper · Tamil (bundled with this app)')
    fireEvent.change(screen.getByRole('combobox', { name: 'Tamil speaker' }), { target: { value: '2' } })
    expect(useSettingsStore.getState().settings.voice.piperSpeaker).toBe(2)
  })
})

import type { ExternalVoice } from '../player'
import type { PiperConfig } from './ids'
import type { WorkerRequest, WorkerResponse } from './piper.worker'

/** Offline Tamil voice shipped in public/voices/piper/ (see README for its source and licence). */
export const PIPER_TAMIL_VOICE = 'ta_IN-google-medium'
export const PIPER_VOICE_ID = 'piper'

export type PiperStatus = 'unknown' | 'missing' | 'available' | 'loading' | 'ready' | 'error'

export interface PiperSpeaker {
  id: number
  code: string
  label: string
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

interface Audio {
  samples: Float32Array
  sampleRate: number
}

/** Whether Tamil sentences should be read by Piper: chosen explicitly, or "Automatic" while Piper is installed. */
export function shouldUsePiper(lang: 'en' | 'ta', ttsVoiceTa: string | null, status: PiperStatus): boolean {
  if (lang !== 'ta' || status === 'missing' || status === 'unknown' || status === 'error') return false
  return ttsVoiceTa === null || ttsVoiceTa === PIPER_VOICE_ID
}

/** Base URL of the voice files, relative to the page (works under any sub-path). */
export function piperBase(): string {
  return new URL('voices/piper/', document.baseURI).href
}

/** Speaker list from the voice config; OpenSLR codes: taf = female, others listed by code. */
export function piperSpeakers(config: Pick<PiperConfig, 'speaker_id_map'> | null): PiperSpeaker[] {
  return Object.entries(config?.speaker_id_map ?? {})
    .map(([code, id]) => ({ id, code, label: `${id + 1} · ${code.startsWith('taf') ? 'female' : 'male'} (${code})` }))
    .sort((a, b) => a.id - b.id)
}

/**
 * Main-thread side of the Piper engine: talks to the worker, caches recent
 * audio (so the next sentence can be prepared while one plays) and plays it
 * through Web Audio.
 */
export class PiperEngine {
  status: PiperStatus = 'unknown'
  config: PiperConfig | null = null
  error: string | null = null
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, { resolve: (r: WorkerResponse) => void }>()
  private cache = new Map<string, Promise<Audio>>()
  private ctx: AudioContext | null = null
  private listeners = new Set<() => void>()
  private readonly voice: string
  private readonly makeWorker: () => Worker

  constructor(voice = PIPER_TAMIL_VOICE, makeWorker = () => new Worker(new URL('./piper.worker.ts', import.meta.url), { type: 'module' })) {
    this.voice = voice
    this.makeWorker = makeWorker
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private setStatus(status: PiperStatus, error: string | null = null) {
    this.status = status
    this.error = error
    this.listeners.forEach((l) => l())
  }

  /** Checks whether the voice files are installed (fetches the 7 KB config only). */
  async detect(): Promise<PiperStatus> {
    if (this.status !== 'unknown' && this.status !== 'missing') return this.status
    try {
      const res = await fetch(`${piperBase()}${this.voice}.onnx.json`, { cache: 'no-cache' })
      const type = res.headers.get('content-type') ?? ''
      // SPA fallbacks answer unknown paths with index.html — that is not a voice.
      if (!res.ok || type.includes('text/html')) {
        this.setStatus('missing')
        return this.status
      }
      this.config = (await res.json()) as PiperConfig
      this.setStatus('available')
    } catch {
      this.setStatus('missing')
    }
    return this.status
  }

  private request(msg: WithoutId<WorkerRequest>): Promise<WorkerResponse> {
    if (!this.worker) {
      this.worker = this.makeWorker()
      // A worker that fails to start would otherwise leave requests hanging.
      this.worker.onerror = (e) => {
        e.preventDefault?.()
        const message = e.message || 'The voice engine failed to start.'
        for (const [id, p] of this.pending) p.resolve({ type: 'error', id, message })
        this.pending.clear()
        this.worker?.terminate()
        this.worker = null
      }
    }
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const p = this.pending.get(e.data.id)
      this.pending.delete(e.data.id)
      p?.resolve(e.data)
    }
    const id = this.nextId++
    return new Promise((resolve) => {
      this.pending.set(id, { resolve })
      this.worker!.postMessage({ ...msg, id } as WorkerRequest)
    })
  }

  /** Loads the model ahead of time (first use takes a few seconds). */
  async preload(): Promise<void> {
    if (this.status === 'ready') return
    if ((await this.detect()) === 'missing') throw new Error('The offline Tamil voice is not installed.')
    this.setStatus('loading')
    const res = await this.request({ type: 'preload', base: piperBase(), voice: this.voice })
    if (res.type === 'error') {
      this.setStatus('error', res.message)
      throw new Error(res.message)
    }
    this.setStatus('ready')
  }

  /** Synthesises speech; repeated requests for the same sentence share one result. */
  synthesize(text: string, opts: { speaker: number; rate: number }): Promise<Audio> {
    const lengthScale = (this.config?.inference.length_scale ?? 1) / Math.min(2, Math.max(0.5, opts.rate))
    const key = `${opts.speaker}|${lengthScale.toFixed(3)}|${text}`
    const hit = this.cache.get(key)
    if (hit) return hit
    const job = (async () => {
      await this.preload()
      const res = await this.request({ type: 'synthesize', base: piperBase(), voice: this.voice, text, speaker: opts.speaker, lengthScale })
      if (res.type === 'error') throw new Error(res.message)
      if (res.type !== 'audio') throw new Error('Unexpected reply from the voice engine.')
      return { samples: res.samples, sampleRate: res.sampleRate }
    })()
    this.cache.set(key, job)
    job.catch(() => this.cache.delete(key))
    // Keep only the most recent sentences.
    while (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value!)
    return job
  }

  private audioContext(): AudioContext {
    this.ctx ??= new AudioContext()
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }

  /** A voice the SpeechPlayer can use for chunks in this voice's language. */
  voiceFor(speaker: number): ExternalVoice {
    return {
      kind: 'external',
      lang: this.config?.language?.code?.replace('_', '-') ?? 'ta-IN',
      prefetch: (text, rate) => void this.synthesize(text, { speaker, rate }).catch(() => {}),
      speak: (text, rate, cb) => {
        let cancelled = false
        let source: AudioBufferSourceNode | null = null
        this.synthesize(text, { speaker, rate }).then(
          ({ samples, sampleRate }) => {
            if (cancelled) return
            if (!samples.length) return cb.onEnd()
            const ctx = this.audioContext()
            const buffer = ctx.createBuffer(1, samples.length, sampleRate)
            buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
            source = ctx.createBufferSource()
            source.buffer = buffer
            source.connect(ctx.destination)
            source.onended = () => !cancelled && cb.onEnd()
            source.start()
          },
          (err) => !cancelled && cb.onError(err),
        )
        return () => {
          cancelled = true
          try {
            source?.stop()
          } catch {
            /* already stopped */
          }
        }
      },
    }
  }
}

let shared: PiperEngine | null = null
export const getPiperEngine = (): PiperEngine => (shared ??= new PiperEngine())

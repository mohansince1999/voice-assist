import { settledLength, splitIntoChunks, toSpeakable, type SpeechChunk, type SpokenLanguage } from './text'

export type PlayerState = 'idle' | 'speaking' | 'paused'

/** A voice not provided by speechSynthesis, e.g. the offline Piper engine. */
export interface ExternalVoice {
  kind: 'external'
  lang: string
  /** Starts speaking; returns a function that cancels playback. */
  speak: (text: string, rate: number, cb: { onEnd: () => void; onError: (err: unknown) => void }) => () => void
  /** Prepares a sentence ahead of time so it starts without delay. */
  prefetch?: (text: string, rate: number) => void
}

export type PlayerVoice = SpeechSynthesisVoice | ExternalVoice

export const isExternalVoice = (v: PlayerVoice | null | undefined): v is ExternalVoice => !!v && (v as ExternalVoice).kind === 'external'

export interface SpeakOptions {
  rate: number
  /** Resolve a voice per language; null = no suitable voice. */
  voiceFor: (lang: SpokenLanguage) => PlayerVoice | null
  onEnd?: () => void
  /** Chunks skipped because no voice exists for their language. */
  onMissingVoice?: (lang: SpokenLanguage) => void
  /** An external voice failed on a sentence (it is skipped). */
  onVoiceError?: (err: unknown) => void
}

/**
 * Sentence-chunked speech with reliable pause/resume. Native
 * speechSynthesis.pause() is unreliable (notably on Linux), so pausing
 * cancels the current sentence and resuming restarts it.
 *
 * Replies can also be spoken while they stream: `begin()`, then `append()`
 * the growing text, then `end()`. Each sentence is spoken as soon as it is
 * complete.
 */
export class SpeechPlayer {
  state: PlayerState = 'idle'
  private chunks: SpeechChunk[] = []
  private index = 0
  private token = 0
  private opts: SpeakOptions | null = null
  /** Streaming: raw text so far, how much of it is queued, whether more may come. */
  private raw = ''
  private consumed = 0
  private open = false
  /** Speaking, but the queue ran dry while waiting for more streamed text. */
  private waiting = false
  /** Cancels the sentence an external voice is playing. */
  private cancelExternal: (() => void) | null = null
  private listeners = new Set<(s: PlayerState) => void>()

  private synth: SpeechSynthesis | undefined

  constructor(synth: SpeechSynthesis | undefined = globalThis.speechSynthesis) {
    this.synth = synth
  }

  subscribe(fn: (s: PlayerState) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private set(state: PlayerState) {
    this.state = state
    this.listeners.forEach((l) => l(state))
  }

  speak(markdown: string, opts: SpeakOptions): void {
    this.begin(opts)
    this.end(markdown)
  }

  /** Starts a streamed reply; nothing is heard until a sentence is complete. */
  begin(opts: SpeakOptions): void {
    this.stop()
    this.opts = opts
    this.raw = ''
    this.consumed = 0
    this.open = true
    this.waiting = true
    this.set('speaking')
  }

  /** Updates the streamed reply with the full text received so far. */
  append(text: string): void {
    if (!this.open) return
    this.raw = text
    this.drain(false)
  }

  /** Marks the streamed reply complete, speaking whatever is left. */
  end(text?: string): void {
    if (!this.open) return
    if (text !== undefined) this.raw = text
    this.drain(true)
    this.open = false
    if (this.waiting && this.state === 'speaking') {
      this.waiting = false
      this.playCurrent()
    }
  }

  private drain(final: boolean) {
    const upto = final ? this.raw.length : settledLength(this.raw)
    if (upto <= this.consumed) return
    const added = splitIntoChunks(toSpeakable(this.raw.slice(this.consumed, upto)))
    this.consumed = upto
    if (!added.length) return
    this.chunks.push(...added)
    if (this.waiting && this.state === 'speaking') {
      this.waiting = false
      this.playCurrent()
    } else this.prefetchNext()
  }

  private playCurrent() {
    const opts = this.opts
    if (!opts) return
    const my = ++this.token
    // Skip chunks whose language has no voice (reported once per language).
    while (this.index < this.chunks.length && !opts.voiceFor(this.chunks[this.index].lang)) {
      opts.onMissingVoice?.(this.chunks[this.index].lang)
      this.index++
    }
    if (this.index >= this.chunks.length) {
      if (this.open) {
        this.waiting = true
        return
      }
      this.set('idle')
      opts.onEnd?.()
      return
    }
    const chunk = this.chunks[this.index]
    const picked = opts.voiceFor(chunk.lang)!
    if (isExternalVoice(picked)) {
      const advance = () => {
        if (my !== this.token || this.state !== 'speaking') return
        this.cancelExternal = null
        this.index++
        this.playCurrent()
      }
      this.cancelExternal = picked.speak(chunk.text, opts.rate, {
        onEnd: advance,
        onError: (err) => {
          console.warn('Voice engine failed', err)
          opts.onVoiceError?.(err)
          advance()
        },
      })
      this.prefetchNext()
      return
    }
    try {
      if (!this.synth) throw new Error('speechSynthesis is not available')
      const u = new SpeechSynthesisUtterance(chunk.text)
      const voice = picked
      u.voice = voice
      u.lang = voice.lang
      u.rate = opts.rate
      u.onend = () => {
        if (my !== this.token || this.state !== 'speaking') return
        this.index++
        this.playCurrent()
      }
      u.onerror = (e) => {
        if (my !== this.token) return
        // 'interrupted'/'canceled' come from our own pause/stop.
        if (e.error === 'interrupted' || e.error === 'canceled') return
        this.index++
        this.playCurrent()
      }
      this.synth.speak(u)
      this.prefetchNext()
    } catch (err) {
      // A broken engine must not leave the player stuck "speaking": skip the sentence.
      console.warn('Speech synthesis failed', err)
      this.index++
      queueMicrotask(() => my === this.token && this.state === 'speaking' && this.playCurrent())
    }
  }

  /** Lets an external voice prepare the following sentence while this one plays. */
  private prefetchNext() {
    const next = this.chunks[this.index + 1]
    const opts = this.opts
    if (!next || !opts) return
    const v = opts.voiceFor(next.lang)
    if (isExternalVoice(v)) v.prefetch?.(next.text, opts.rate)
  }

  private silence() {
    this.cancelExternal?.()
    this.cancelExternal = null
    this.synth?.cancel()
  }

  pause(): void {
    if (this.state !== 'speaking') return
    this.token++
    this.silence()
    this.set('paused')
  }

  resume(): void {
    if (this.state !== 'paused') return
    this.set('speaking')
    this.playCurrent()
  }

  stop(): void {
    const wasActive = this.state !== 'idle'
    this.token++
    this.silence()
    this.chunks = []
    this.index = 0
    this.open = false
    this.waiting = false
    this.raw = ''
    this.consumed = 0
    if (wasActive) this.set('idle')
  }
}

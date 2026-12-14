/**
 * Tiny energy-based voice activity detector for end-of-turn detection.
 *
 * Feed it the 0..1 input level each animation frame. It tracks the
 * background noise floor, decides when speech starts (level clearly above the
 * floor for `minSpeechMs`) and reports the end of the turn after
 * `silenceMs` of quiet following speech. If nobody speaks within
 * `noSpeechMs`, it reports a timeout so the caller can stop listening.
 */
export interface VadOptions {
  /** Quiet time after speech that ends the turn. */
  silenceMs?: number
  /** Speech must last this long to count (ignores clicks and pops). */
  minSpeechMs?: number
  /** Give up if no speech starts within this time. 0 = never. */
  noSpeechMs?: number
  /** Minimum level that can count as speech, whatever the noise floor. */
  minThreshold?: number
}

export type VadEvent = 'speech-start' | 'speech-end' | 'no-speech' | null

export class Vad {
  speaking = false
  /** Whether speech was detected at any point. */
  heard = false
  private floor = 0.02
  private aboveSince: number | null = null
  private belowSince: number | null = null
  private startedAt: number | null = null
  private done = false
  private readonly silenceMs: number
  private readonly minSpeechMs: number
  private readonly noSpeechMs: number
  private readonly minThreshold: number

  constructor(opts: VadOptions = {}) {
    this.silenceMs = opts.silenceMs ?? 1200
    this.minSpeechMs = opts.minSpeechMs ?? 150
    this.noSpeechMs = opts.noSpeechMs ?? 0
    this.minThreshold = opts.minThreshold ?? 0.06
  }

  /** Current level needed to count as speech. */
  get threshold(): number {
    return Math.max(this.minThreshold, this.floor * 2.5)
  }

  push(level: number, now: number): VadEvent {
    if (this.done) return null
    this.startedAt ??= now
    const loud = level >= this.threshold

    if (!this.speaking) {
      // Track the noise floor only while nobody is talking.
      this.floor = this.floor * 0.95 + Math.min(level, 0.2) * 0.05
      if (loud) {
        this.aboveSince ??= now
        if (now - this.aboveSince >= this.minSpeechMs) {
          this.speaking = true
          this.heard = true
          this.belowSince = null
          return 'speech-start'
        }
      } else {
        this.aboveSince = null
        if (!this.heard && this.noSpeechMs > 0 && now - this.startedAt >= this.noSpeechMs) {
          this.done = true
          return 'no-speech'
        }
      }
      return null
    }

    if (loud) {
      this.belowSince = null
      return null
    }
    this.belowSince ??= now
    if (now - this.belowSince >= this.silenceMs) {
      this.speaking = false
      this.done = true
      return 'speech-end'
    }
    return null
  }
}

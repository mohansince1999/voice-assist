import { Vad, type VadOptions } from './vad'
import { encodeWav, mixToMono, resampleLinear, rms } from './wav'

export class VoiceError extends Error {
  readonly code: 'permission' | 'no-device' | 'insecure' | 'unsupported' | 'network' | 'language' | 'no-speech' | 'engine' | 'aborted'
  constructor(code: VoiceError['code'], message: string) {
    super(message)
    this.name = 'VoiceError'
    this.code = code
  }
}

export function micErrorFrom(err: unknown): VoiceError {
  const name = (err as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return new VoiceError('permission', 'Microphone access was blocked. Allow it from the address bar (site settings) and try again.')
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new VoiceError('no-device', 'No microphone was found.')
  if (name === 'NotReadableError') return new VoiceError('no-device', 'The microphone is in use by another application.')
  return new VoiceError('engine', err instanceof Error ? err.message : 'Could not start the microphone.')
}

export const MAX_RECORDING_MS = 30_000

export interface Recording {
  /** Stops and returns the recorded audio. */
  stop: () => Promise<Blob>
  cancel: () => void
}

/**
 * Records from the microphone with MediaRecorder and reports a 0..1 input
 * level for the UI. Auto-stops after MAX_RECORDING_MS (gemma audio input is
 * designed for short clips).
 */
export interface RecordingOptions {
  onLevel?: (level: number) => void
  /** Called when recording stopped by itself (time limit, or end of speech with `endpointing`). */
  onAutoStop?: () => void
  /** Stop automatically when the speaker goes quiet (hands-free turns). */
  endpointing?: VadOptions
  onSpeechStart?: () => void
}

async function openMic(): Promise<MediaStream> {
  if (!globalThis.isSecureContext) throw new VoiceError('insecure', 'The microphone only works on https:// or localhost.')
  if (!navigator.mediaDevices?.getUserMedia) throw new VoiceError('unsupported', 'This browser cannot record audio.')
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
  } catch (err) {
    throw micErrorFrom(err)
  }
}

/** Reports the live 0..1 level of a stream every animation frame. Returns a stop function. */
function meter(stream: MediaStream, onFrame: (level: number) => void): () => void {
  const ctx = new AudioContext()
  // Contexts created outside a click (e.g. hands-free re-listening) can start suspended and would read silence.
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  ctx.createMediaStreamSource(stream).connect(analyser)
  const buf = new Float32Array(analyser.fftSize)
  let raf = 0
  const tick = () => {
    analyser.getFloatTimeDomainData(buf)
    onFrame(Math.min(1, rms(buf) * 4))
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(raf)
    if (ctx.state !== 'closed') ctx.close().catch(() => {})
  }
}

/**
 * Listens to the microphone without recording and calls `onSpeech` once when
 * someone starts talking. Used to let the user interrupt spoken replies.
 */
export async function watchForSpeech(onSpeech: () => void, opts: VadOptions = {}): Promise<() => void> {
  const stream = await openMic()
  const vad = new Vad({ minSpeechMs: 250, minThreshold: 0.1, ...opts })
  let fired = false
  const stopMeter = meter(stream, (level) => {
    if (!fired && vad.push(level, performance.now()) === 'speech-start') {
      fired = true
      onSpeech()
    }
  })
  return () => {
    stopMeter()
    stream.getTracks().forEach((t) => t.stop())
  }
}

export async function startRecording(opts: RecordingOptions = {}): Promise<Recording> {
  if (typeof MediaRecorder === 'undefined') throw new VoiceError('unsupported', 'This browser cannot record audio.')
  const stream = await openMic()

  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)

  const autoStop = () => {
    if (recorder.state !== 'recording') return
    recorder.stop()
    opts.onAutoStop?.()
  }
  const vad = opts.endpointing ? new Vad(opts.endpointing) : null
  const stopMeter = meter(stream, (level) => {
    opts.onLevel?.(level)
    const ev = vad?.push(level, performance.now())
    if (ev === 'speech-start') opts.onSpeechStart?.()
    else if (ev === 'speech-end' || ev === 'no-speech') autoStop()
  })

  const cleanup = () => {
    stopMeter()
    clearTimeout(timer)
    stream.getTracks().forEach((t) => t.stop())
  }
  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      cleanup()
      resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }))
    }
  })
  const timer = setTimeout(autoStop, MAX_RECORDING_MS)

  recorder.start(250)
  return {
    stop: () => {
      if (recorder.state === 'recording') recorder.stop()
      return stopped
    },
    cancel: () => {
      recorder.onstop = () => cleanup()
      if (recorder.state === 'recording') recorder.stop()
      else cleanup()
    },
  }
}

/** Decodes recorded audio (webm/ogg/…) and converts it to 16 kHz mono WAV for speech models. */
export async function toWav16k(blob: Blob): Promise<{ wav: ArrayBuffer; seconds: number; level: number }> {
  const ctx = new AudioContext()
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
    const mono = resampleLinear(mixToMono(channels), audio.sampleRate, 16000)
    return { wav: encodeWav(mono, 16000), seconds: mono.length / 16000, level: rms(mono) }
  } finally {
    if (ctx.state !== 'closed') ctx.close().catch(() => {})
  }
}

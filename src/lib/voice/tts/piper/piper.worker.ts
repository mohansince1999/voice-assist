/// <reference lib="webworker" />
/**
 * Offline Piper text-to-speech, entirely in this worker:
 * espeak-ng phonemizer (wasm) → Piper 1.5 phoneme ids → VITS model (onnxruntime-web, wasm).
 * All files are served by the app itself from `voices/piper/` — nothing is fetched from the internet.
 */
import * as ort from 'onnxruntime-web/wasm'
import { parsePhonemizerOutput, phonemesToIds, type PiperConfig } from './ids'

export type WorkerRequest =
  | { type: 'synthesize'; id: number; base: string; voice: string; text: string; speaker: number; lengthScale?: number }
  | { type: 'preload'; id: number; base: string; voice: string }

export type WorkerResponse =
  | { type: 'audio'; id: number; samples: Float32Array; sampleRate: number; missing: string[] }
  | { type: 'ready'; id: number; loadMs: number }
  | { type: 'error'; id: number; message: string }

interface PhonemizerModule {
  callMain: (args: string[]) => number
}
type CreatePhonemizer = (opts: { print: (l: string) => void; printErr: (l: string) => void; locateFile: (f: string) => string }) => Promise<PhonemizerModule>

interface Loaded {
  config: PiperConfig
  session: ort.InferenceSession
  phonemizer: PhonemizerModule
  output: string[]
}

let loading: Promise<Loaded> | null = null
let createPhonemizer: CreatePhonemizer | null = null

async function newPhonemizer(base: string, output: string[]): Promise<PhonemizerModule> {
  createPhonemizer ??= ((await import(/* @vite-ignore */ `${base}piper_phonemize.mjs`)) as { default: CreatePhonemizer }).default
  return createPhonemizer({
    print: (l) => output.push(l),
    printErr: (l) => output.push(`ERR ${l}`),
    locateFile: (f) => `${base}${f}`,
  })
}

function load(base: string, voice: string): Promise<Loaded> {
  loading ??= (async () => {
    const res = await fetch(`${base}${voice}.onnx.json`)
    if (!res.ok) throw new Error(`Voice config not found (${res.status}).`)
    const config = (await res.json()) as PiperConfig
    // onnxruntime's own wasm is bundled by Vite next to this worker (assets/), so no wasmPaths.
    // Threads need cross-origin isolation, which a plain static server does not provide.
    ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1
    const output: string[] = []
    const [session, phonemizer] = await Promise.all([
      ort.InferenceSession.create(`${base}${voice}.onnx`, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }),
      newPhonemizer(base, output),
    ])
    return { config, session, phonemizer, output }
  })()
  loading.catch(() => (loading = null))
  return loading
}

async function phonemize(l: Loaded, base: string, text: string): Promise<string[][]> {
  const run = () => {
    l.output.length = 0
    l.phonemizer.callMain(['-l', l.config.espeak.voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data'])
    const err = l.output.find((x) => x.startsWith('ERR '))
    if (err) throw new Error(err.slice(4))
    return parsePhonemizerOutput(l.output, l.config)
  }
  try {
    return run()
  } catch {
    // The phonemizer is a CLI compiled to wasm; if a second run fails, start a fresh instance.
    l.phonemizer = await newPhonemizer(base, l.output)
    return run()
  }
}

async function synthesize(req: Extract<WorkerRequest, { type: 'synthesize' }>): Promise<WorkerResponse> {
  const l = await load(req.base, req.voice)
  const { config, session } = l
  const sentences = await phonemize(l, req.base, req.text)
  const chunks: Float32Array[] = []
  const missing = new Set<string>()
  const speaker = Math.min(Math.max(0, req.speaker), Math.max(0, config.num_speakers - 1))
  for (const phones of sentences) {
    const { ids, missing: miss } = phonemesToIds(phones, config.phoneme_id_map)
    miss.forEach((m) => missing.add(m))
    if (ids.length <= 3) continue
    const feeds: Record<string, ort.Tensor> = {
      input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', Float32Array.from([config.inference.noise_scale, req.lengthScale ?? config.inference.length_scale, config.inference.noise_w]), [3]),
    }
    if (config.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(speaker)]), [1])
    const out = await session.run(feeds)
    chunks.push(out.output.data as Float32Array)
  }
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const samples = new Float32Array(total)
  let at = 0
  for (const c of chunks) {
    samples.set(c, at)
    at += c.length
  }
  return { type: 'audio', id: req.id, samples, sampleRate: config.audio.sample_rate, missing: [...missing] }
}

const scope = self as unknown as DedicatedWorkerGlobalScope
scope.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data
  try {
    if (req.type === 'preload') {
      const t = performance.now()
      await load(req.base, req.voice)
      scope.postMessage({ type: 'ready', id: req.id, loadMs: Math.round(performance.now() - t) } satisfies WorkerResponse)
    } else {
      const res = await synthesize(req)
      scope.postMessage(res, res.type === 'audio' ? [res.samples.buffer] : [])
    }
  } catch (err) {
    scope.postMessage({ type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) } satisfies WorkerResponse)
  }
}

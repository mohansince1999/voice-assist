/**
 * Piper (1.5) phoneme handling, ported from piper1-gpl:
 * espeak-ng IPA → NFD code points → merged vowel clusters → ids
 * framed as  ^ _ (phoneme _)* $.
 */

export interface PiperConfig {
  audio: { sample_rate: number }
  espeak: { voice: string }
  inference: { noise_scale: number; length_scale: number; noise_w: number }
  phoneme_id_map: Record<string, number[]>
  num_speakers: number
  speaker_id_map?: Record<string, number>
  vowel_clusters?: string[][]
  piper_version?: string
  language?: { code: string; name_english?: string; name_native?: string }
}

const PAD = '_'
const BOS = '^'
const EOS = '$'

/** Splits espeak IPA into Piper phonemes: drops "(en)" language flags, decomposes to NFD code points. */
export function splitPhonemes(ipa: string): string[] {
  return Array.from(ipa.replace(/\([^)]+\)/g, '').normalize('NFD'))
}

/** Merges adjacent vowel clusters (e.g. a + ɪ → aɪ), longest match first. */
export function mergeVowelClusters(phones: string[], clusters: string[][] = []): string[] {
  if (!clusters.length) return phones
  const known = new Set(clusters.map((c) => c.join('\u0000')))
  const maxLen = Math.max(...clusters.map((c) => c.length))
  const out: string[] = []
  for (let i = 0; i < phones.length; ) {
    let matched = 0
    for (let n = Math.min(maxLen, phones.length - i); n > 1; n--) {
      if (known.has(phones.slice(i, i + n).join('\u0000'))) {
        matched = n
        break
      }
    }
    if (matched) {
      out.push(phones.slice(i, i + matched).join(''))
      i += matched
    } else out.push(phones[i++])
  }
  return out
}

/** Phonemes → model input ids. Unknown phonemes are skipped (as Piper does). */
export function phonemesToIds(phones: string[], idMap: Record<string, number[]>): { ids: number[]; missing: string[] } {
  const ids = [...idMap[BOS], ...idMap[PAD]]
  const missing: string[] = []
  for (const p of phones) {
    const id = idMap[p]
    if (!id) {
      missing.push(p)
      continue
    }
    ids.push(...id, ...idMap[PAD])
  }
  ids.push(...idMap[EOS])
  return { ids, missing }
}

/**
 * The bundled phonemizer (piper-phonemize, wasm) reports phoneme ids in the
 * classic Piper map, which shares ids 0–160 with Piper 1.5. Decode them back
 * to phonemes so 1.5 voices can apply their vowel clusters and own id map.
 */
export function idsToPhonemes(ids: number[], idMap: Record<string, number[]>): string[] {
  const byId = new Map<number, string>()
  for (const [p, [id]] of Object.entries(idMap)) if (p.length === 1 || !byId.has(id)) byId.set(id, p)
  const skip = new Set([idMap[PAD]?.[0], idMap[BOS]?.[0], idMap[EOS]?.[0]])
  return ids.filter((id) => !skip.has(id)).map((id) => byId.get(id) ?? '')
}

/** Text output of one phonemizer run → phonemes per sentence. */
export function parsePhonemizerOutput(lines: string[], config: PiperConfig): string[][] {
  const sentences: string[][] = []
  for (const line of lines) {
    let data: { phonemes?: string | string[]; phoneme_ids?: number[] }
    try {
      data = JSON.parse(line)
    } catch {
      continue
    }
    let phones: string[] | null = null
    if (typeof data.phonemes === 'string') phones = splitPhonemes(data.phonemes)
    else if (Array.isArray(data.phonemes)) phones = splitPhonemes(data.phonemes.join(''))
    else if (Array.isArray(data.phoneme_ids)) phones = idsToPhonemes(data.phoneme_ids, config.phoneme_id_map)
    if (phones?.length) sentences.push(mergeVowelClusters(phones.filter(Boolean), config.vowel_clusters))
  }
  return sentences
}

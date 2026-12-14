/** Turns model markdown into text that sounds natural when spoken. */
export function toSpeakable(markdown: string): string {
  return (
    markdown
      // Fenced code is unreadable aloud.
      .replace(/```[\s\S]*?(```|$)/g, ' (code block omitted) ')
      .replace(/`([^`]+)`/g, '$1')
      // Images and links → their text.
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, 'link')
      // Tables: drop separator rows and outer pipes, turn inner pipes into pauses.
      .replace(/^[ \t]*\|?[ \t]*:?-{3,}.*$/gm, '')
      .replace(/^[ \t]*\|[ \t]*|[ \t]*\|[ \t]*$/gm, '')
      .replace(/[ \t]*\|[ \t]*/g, ', ')
      // Headings, emphasis, list markers, quotes, rules.
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g, '$2')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*([-*_]\s*){3,}$/gm, '')
      // Emoji and pictographs.
      .replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '')
      // Emphasis markers left over when a reply is spoken in pieces.
      .replace(/\*\*|__|~~/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/^ +| +$/gm, '')
      .replace(/\n{2,}/g, '\n')
      .trim()
  )
}

export type SpokenLanguage = 'en' | 'ta'

export interface SpeechChunk {
  text: string
  lang: SpokenLanguage
}

const TAMIL = /[஀-௿]/g
const LATIN = /[A-Za-z]/g

/** Majority script decides the voice: Tamil script → Tamil voice, otherwise English. */
export function chunkLanguage(text: string): SpokenLanguage {
  const ta = text.match(TAMIL)?.length ?? 0
  const en = text.match(LATIN)?.length ?? 0
  return ta > en ? 'ta' : 'en'
}

/**
 * Splits text into sentence-sized chunks (≤ maxLen). Short utterances avoid
 * Chrome cutting off long ones, allow per-sentence voice switching for mixed
 * English/Tamil replies, and make pause/resume granular.
 */
export function splitIntoChunks(text: string, maxLen = 200): SpeechChunk[] {
  const sentences = text
    .split(/(?<=[.!?।…])\s+|\n+/u)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s))
  const out: SpeechChunk[] = []
  for (const sentence of sentences) {
    let rest = sentence
    while (rest.length > maxLen) {
      // Break at the last comma/semicolon/space before the limit.
      const window = rest.slice(0, maxLen)
      const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(' '))
      const at = cut > maxLen / 3 ? cut + 1 : maxLen
      out.push({ text: rest.slice(0, at).trim(), lang: chunkLanguage(rest.slice(0, at)) })
      rest = rest.slice(at).trim()
    }
    if (rest) out.push({ text: rest, lang: chunkLanguage(rest) })
  }
  // Merge consecutive tiny chunks of the same language for smoother speech.
  return out.reduce<SpeechChunk[]>((acc, c) => {
    const prev = acc.at(-1)
    if (prev && prev.lang === c.lang && prev.text.length + c.text.length + 1 <= maxLen && prev.text.length < 60) prev.text += ` ${c.text}`
    else acc.push({ ...c })
    return acc
  }, [])
}

/**
 * Length of the prefix of a streaming reply that is safe to speak: it ends at
 * a sentence or line break that more text has already followed, and never
 * cuts into an unfinished code block.
 */
export function settledLength(raw: string): number {
  let limit = raw.length
  const fences = [...raw.matchAll(/```/g)]
  if (fences.length % 2 === 1) limit = fences.at(-1)!.index
  const head = raw.slice(0, limit)
  let end = 0
  for (const m of head.matchAll(/[.!?।…](?=\s)|\n/gu)) end = m.index + m[0].length
  return end
}

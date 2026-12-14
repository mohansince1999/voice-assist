import { detectLanguage, findLanguage, LANGUAGES, type Language } from './languages'

export type Intent = 'chat' | 'translate' | 'code' | 'vision'

export const INTENT_LABEL: Record<Intent, string> = {
  chat: 'General chat',
  translate: 'Translation',
  code: 'Code',
  vision: 'Image understanding',
}

export interface TranslationRequest {
  text: string
  source: Language
  target: Language
}

const LANG_WORD = '([\\p{L}\\p{M}]+)'

/**
 * Recognises explicit translation commands. Returns null unless the request is
 * unambiguous — better to answer with the general model than to misroute.
 *
 * Supported forms:
 *   "Translate to Tamil: Good morning"     "Translate from English into Tamil - text"
 *   "Translate 'good morning' to Tamil"    "Translate this into French: …"
 *   "தமிழில் மொழிபெயர்: Good morning"       "ஆங்கிலத்தில் மொழிபெயர்க்கவும்: வணக்கம்"
 */
export function parseTranslationRequest(input: string): TranslationRequest | null {
  const text = input.trim()
  let m: RegExpMatchArray | null

  // 1. "translate [this|the following] [from X] [to|into Y]: <text>"
  m = text.match(
    new RegExp(
      `^(?:please\\s+|can you\\s+|could you\\s+)?translate(?:\\s+(?:this|the following|it|text))?(?:\\s+from\\s+${LANG_WORD})?(?:\\s+(?:to|into|in)\\s+${LANG_WORD})?\\s*[:\\-–—]\\s*([\\s\\S]+)$`,
      'iu',
    ),
  )
  if (m) return build(m[3], m[1], m[2])

  // 2. "translate <text> [from X] to|into Y"
  m = text.match(
    new RegExp(`^(?:please\\s+|can you\\s+|could you\\s+)?translate\\s+([\\s\\S]+?)(?:\\s+from\\s+${LANG_WORD})?\\s+(?:to|into|in)\\s+${LANG_WORD}\\s*[.?!]?$`, 'iu'),
  )
  if (m) return build(m[1], m[2], m[3], true)

  // 3. Tamil command: "<language>(இல்) மொழிபெயர்[க்கவும்|ப்பு]: <text>"
  m = text.match(new RegExp(`^${LANG_WORD}\\s+மொழிபெயர்[\\p{L}\\p{M}]*\\s*[:\\-–—]\\s*([\\s\\S]+)$`, 'u'))
  if (m) return build(m[2], undefined, m[1])

  return null
}

function stripQuotes(s: string): string {
  return s.trim().replace(/^["'“”‘’«](.*)["'“”‘’»]$/su, '$1').trim()
}

function build(rawText: string | undefined, sourceWord: string | undefined, targetWord: string | undefined, requireTarget = false): TranslationRequest | null {
  const text = stripQuotes(rawText ?? '')
  if (!text) return null
  const target = findLanguage(targetWord)
  if (targetWord && !target) return null // "translate x to <not a language>" → not a translation request
  if (requireTarget && !target) return null
  const source = findLanguage(sourceWord) ?? detectLanguage(text)
  // No explicit target: Tamil ↔ English is the most useful default here.
  const resolvedTarget = target ?? (source.code === 'en' ? LANGUAGES.find((l) => l.code === 'ta')! : LANGUAGES[0])
  if (resolvedTarget.code === source.code) return null
  return { text, source, target: resolvedTarget }
}

export interface ImageTranslationRequest {
  /** Explicit source language, if the user named one; otherwise detected from the extracted text. */
  source?: Language
  target: Language
}

/**
 * Translation commands that refer to text inside attached images, e.g.
 *   "Translate to Tamil"   "Translate this image into English."   "Translate the text in this image into Tamil"
 *   "Translate from Tamil to English"   "தமிழில் மொழிபெயர்"   "ஆங்கிலத்தில் மொழிபெயர்க்கவும்"
 */
export function parseImageTranslationRequest(input: string): ImageTranslationRequest | null {
  const text = input.trim().replace(/[.!?。]+$/u, '')
  let m = text.match(
    new RegExp(
      `^(?:please\\s+|can you\\s+|could you\\s+)?translate(?:\\s+(?:this|it|the text|the text in (?:this|the) (?:image|picture|photo)s?|(?:this|the) (?:image|picture|photo)s?|(?:this|the) (?:image|picture|photo)s?(?:'s)? text|the image text))?(?:\\s+from\\s+${LANG_WORD})?\\s+(?:to|into|in)\\s+${LANG_WORD}$`,
      'iu',
    ),
  )
  if (m) {
    const target = findLanguage(m[2])
    const source = m[1] ? findLanguage(m[1]) : undefined
    if (!target || (m[1] && !source) || source?.code === target.code) return null
    return { source, target }
  }
  m = text.match(new RegExp(`^${LANG_WORD}\\s+மொழிபெயர்[\\p{L}\\p{M}]*$`, 'u'))
  if (m) {
    const target = findLanguage(m[1])
    return target ? { target } : null
  }
  return null
}

const CODE_PATTERNS: RegExp[] = [
  /```/,
  /\b(TypeError|SyntaxError|ReferenceError|NullPointerException|Traceback \(most recent call last\)|segmentation fault)\b/,
  /\b(code|coding|debug(?:ging)?|stack ?trace|compile[rs]?|regex(?:p)?|refactor(?:ing)?|unit tests?|typescript|javascript|python|java|kotlin|swift|rust|golang|c\+\+|c#|php|sql query|html|css|tailwind|react (?:component|hook)s?|node\.?js|bash script|shell script|api endpoint|algorithm|function that|write a (?:script|program))\b/i,
  /^\s*(?:def |class \w+[:(]|import \w+|from \w+ import|function \w+\(|const \w+ = |#include <)/m,
]

export function detectIntent(text: string, opts: { hasImages?: boolean } = {}): Intent {
  if (opts.hasImages) return parseImageTranslationRequest(text) ? 'translate' : 'vision'
  if (parseTranslationRequest(text)) return 'translate'
  if (CODE_PATTERNS.some((p) => p.test(text))) return 'code'
  return 'chat'
}

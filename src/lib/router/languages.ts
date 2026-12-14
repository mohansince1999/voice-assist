export interface Language {
  code: string
  name: string
  /** Lowercase names/aliases users may type. */
  aliases: string[]
  /** Unicode script test, for auto-detecting the source language. */
  script?: RegExp
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', aliases: ['english', 'eng', 'ஆங்கிலம்', 'ஆங்கிலத்தில்', 'ஆங்கிலத்திற்கு'] },
  { code: 'ta', name: 'Tamil', aliases: ['tamil', 'tamizh', 'thamizh', 'தமிழ்', 'தமிழில்', 'தமிழுக்கு'], script: /[஀-௿]/ },
  { code: 'hi', name: 'Hindi', aliases: ['hindi', 'இந்தி'], script: /[ऀ-ॿ]/ },
  { code: 'ml', name: 'Malayalam', aliases: ['malayalam', 'மலையாளம்'], script: /[ഀ-ൿ]/ },
  { code: 'te', name: 'Telugu', aliases: ['telugu', 'தெலுங்கு'], script: /[ఀ-౿]/ },
  { code: 'kn', name: 'Kannada', aliases: ['kannada', 'கன்னடம்'], script: /[ಀ-೿]/ },
  { code: 'si', name: 'Sinhala', aliases: ['sinhala', 'sinhalese', 'சிங்களம்'], script: /[඀-෿]/ },
  { code: 'ar', name: 'Arabic', aliases: ['arabic', 'அரபு'], script: /[؀-ۿ]/ },
  { code: 'zh', name: 'Chinese', aliases: ['chinese', 'mandarin', 'சீனம்'], script: /[一-鿿]/ },
  { code: 'ja', name: 'Japanese', aliases: ['japanese', 'ஜப்பானிய'], script: /[぀-ヿ]/ },
  { code: 'ko', name: 'Korean', aliases: ['korean'], script: /[가-힯]/ },
  { code: 'ru', name: 'Russian', aliases: ['russian'], script: /[Ѐ-ӿ]/ },
  { code: 'fr', name: 'French', aliases: ['french', 'பிரெஞ்சு'] },
  { code: 'de', name: 'German', aliases: ['german', 'ஜெர்மன்'] },
  { code: 'es', name: 'Spanish', aliases: ['spanish', 'ஸ்பானிஷ்'] },
  { code: 'it', name: 'Italian', aliases: ['italian'] },
  { code: 'pt', name: 'Portuguese', aliases: ['portuguese'] },
  { code: 'nl', name: 'Dutch', aliases: ['dutch'] },
  { code: 'tr', name: 'Turkish', aliases: ['turkish'] },
  { code: 'ur', name: 'Urdu', aliases: ['urdu'] },
  { code: 'bn', name: 'Bengali', aliases: ['bengali', 'bangla'], script: /[ঀ-৿]/ },
  { code: 'ms', name: 'Malay', aliases: ['malay', 'bahasa melayu'] },
  { code: 'id', name: 'Indonesian', aliases: ['indonesian', 'bahasa indonesia'] },
]

export function findLanguage(word: string | undefined): Language | undefined {
  if (!word) return undefined
  const w = word.trim().toLowerCase()
  return LANGUAGES.find((l) => l.aliases.includes(w) || l.code === w)
}

/** Script-based guess; Latin script defaults to English. */
export function detectLanguage(text: string): Language {
  for (const l of LANGUAGES) if (l.script?.test(text)) return l
  return LANGUAGES[0]
}

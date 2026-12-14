export function titlePrompt(user: string, reply: string): string {
  return (
    'Write a short, specific title (3 to 6 words) for this conversation. ' +
    'Use the same language as the user. Reply with the title only — no quotes, no punctuation at the end, no emoji.\n\n' +
    `User: ${user.slice(0, 600)}\nAssistant: ${reply.slice(0, 600)}`
  )
}

/** Normalises a model-generated title; returns null when unusable. */
export function cleanTitle(raw: string): string | null {
  const firstLine = raw
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  if (!firstLine) return null
  const t = firstLine
    .replace(/^(title|தலைப்பு)\s*[:：-]\s*/i, '')
    .replace(/^[#*_"'“”‘’`\s]+|[#*_"'“”‘’`\s.!。]+$/g, '')
    .trim()
  if (t.length < 2) return null
  return t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t
}

import type { OllamaMessage } from '../ollama/types'
import type { ChatMessage } from './types'

export const DEFAULT_IMAGE_PROMPT = 'Describe this image.'
const UNSEEN_IMAGE_NOTE = '(The user shared an image that you cannot see.)'

/** Messages whose turns are sent to the model as context. */
export function contextMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((m) => m.role === 'user' || ((m.status === 'done' || m.status === 'stopped') && m.content.trim() !== ''))
}

/**
 * Conversation context sent to Ollama: completed turns only. Failed, stopped
 * with no text, or still-pending assistant messages are excluded so the model
 * never sees partial/garbage turns. Thinking traces are never sent back.
 *
 * `images` maps user message id → base64 images; pass it only for vision models.
 */
export function toOllamaHistory(messages: ChatMessage[], images?: Map<string, string[]>): OllamaMessage[] {
  return contextMessages(messages).map((m) => {
    const hasAttachments = !!m.attachments?.length
    const imgs = images?.get(m.id)
    let content = m.content
    if (m.role === 'user' && hasAttachments && !content.trim()) content = imgs ? DEFAULT_IMAGE_PROMPT : UNSEEN_IMAGE_NOTE
    else if (m.role === 'user' && hasAttachments && !imgs) content = `${UNSEEN_IMAGE_NOTE}\n\n${content}`
    return imgs?.length ? { role: m.role, content, images: imgs } : { role: m.role, content }
  })
}

/** Rough tokens per image for budgeting (gemma4 measured ~90; kept conservative). */
export const IMAGE_TOKENS = 300
/** Tokens kept free for the reply (more when the model thinks first). */
export const REPLY_RESERVE = 1024
export const THINKING_RESERVE = 2048

/**
 * Conservative token estimate. Measured with gemma4: English ≈ 4.9 chars per
 * token, Tamil ≈ 4.5, Tanglish ≈ 3.2, code ≈ 2.3 — 3 chars/token errs on the
 * safe side for chat, plus a little per-message template overhead.
 */
export function estimateTokens(m: OllamaMessage): number {
  return Math.ceil(m.content.length / 3) + 8 + (m.images?.length ?? 0) * IMAGE_TOKENS
}

/**
 * Drops the oldest turns until the request fits the context window, so the
 * model never silently loses the *latest* message (Ollama truncates from the
 * front). Leading system messages and the final message are always kept, and
 * the kept history starts at a user turn.
 */
export function fitToContext(messages: OllamaMessage[], numCtx: number, reserve = REPLY_RESERVE): { messages: OllamaMessage[]; omitted: number } {
  const system = messages.filter((m, i) => m.role === 'system' && messages.slice(0, i).every((p) => p.role === 'system'))
  const rest = messages.slice(system.length)
  let budget = numCtx - reserve - system.reduce((n, m) => n + estimateTokens(m), 0)
  let start = rest.length
  for (let i = rest.length - 1; i >= 0; i--) {
    const cost = estimateTokens(rest[i])
    if (i < rest.length - 1 && cost > budget) break
    budget -= cost
    start = i
  }
  while (start < rest.length - 1 && rest[start].role !== 'user') start++
  return { messages: [...system, ...rest.slice(start)], omitted: start }
}

import type { Intent } from '../router/intents'

export type MessageRole = 'user' | 'assistant'
export type MessageStatus = 'pending' | 'streaming' | 'done' | 'error' | 'stopped'

export interface GenerationStats {
  evalCount?: number
  tokensPerSecond?: number
  totalMs?: number
  loadMs?: number
}

/** Image metadata kept on the message; the bytes live in the IndexedDB `attachments` store. */
export interface AttachmentMeta {
  id: string
  name: string
  mimeType: string
  size: number
  width: number
  height: number
}

/** Step 1 of image translation: text read from the image by a vision model. */
export interface ExtractedText {
  text: string
  model: string
  done: boolean
}

export interface ChatMessage {
  id: string
  conversationId: string
  role: MessageRole
  content: string
  createdAt: number
  status: MessageStatus
  /** Model that produced (assistant) or was asked (user) this message. */
  model?: string
  /** Router decision recorded on assistant replies, shown to the user. */
  intent?: Intent
  routeNote?: string
  thinking?: string
  thinkingMs?: number
  stats?: GenerationStats
  editedAt?: number
  /** Earlier messages left out because they did not fit the context window. */
  omitted?: number
  /** User message dictated in a voice conversation. */
  via?: 'voice'
  attachments?: AttachmentMeta[]
  extracted?: ExtractedText
  /** Live progress label for multi-step generations (not meaningful once done). */
  phase?: string
  error?: { title: string; detail: string }
}

export type TitleSource = 'auto' | 'ai' | 'user'

export interface Conversation {
  id: string
  title: string
  titleSource: TitleSource
  createdAt: number
  updatedAt: number
  pinned: boolean
  /** Last model used, for display. */
  model?: string
  messageCount: number
}

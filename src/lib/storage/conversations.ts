import type { ChatMessage, Conversation } from '../chat/types'
import { getDb } from './db'

/** All conversations, most recently updated first. */
export async function listConversations(): Promise<Conversation[]> {
  const db = await getDb()
  const all = await db.getAllFromIndex('conversations', 'by-updated')
  return all.reverse()
}

export async function saveConversation(conv: Conversation): Promise<void> {
  const db = await getDb()
  await db.put('conversations', conv)
}

/**
 * Messages of one conversation in chronological order. Messages left
 * pending/streaming by a closed tab are reported as stopped.
 */
export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  const db = await getDb()
  const msgs = await db.getAllFromIndex('messages', 'by-conversation', conversationId)
  return msgs
    .map((m) => (m.status === 'pending' || m.status === 'streaming' ? { ...m, status: 'stopped' as const } : m))
    .sort((a, b) => a.createdAt - b.createdAt)
}

export async function saveMessage(msg: ChatMessage): Promise<void> {
  const db = await getDb()
  await db.put('messages', msg)
}

export async function deleteMessages(ids: string[]): Promise<void> {
  if (!ids.length) return
  const db = await getDb()
  const tx = db.transaction(['messages', 'attachments'], 'readwrite')
  const byMessage = tx.objectStore('attachments').index('by-message')
  await Promise.all(
    ids.flatMap((id) => [
      tx.objectStore('messages').delete(id),
      byMessage.getAllKeys(id).then((keys) => Promise.all(keys.map((k) => tx.objectStore('attachments').delete(k)))),
    ]),
  )
  await tx.done
}

/** Deletes a conversation with all its messages and attachments. */
export async function deleteConversation(id: string): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['conversations', 'messages', 'attachments'], 'readwrite')
  const msgKeys = await tx.objectStore('messages').index('by-conversation').getAllKeys(id)
  const attKeys = await tx.objectStore('attachments').index('by-conversation').getAllKeys(id)
  await Promise.all([
    tx.objectStore('conversations').delete(id),
    ...msgKeys.map((k) => tx.objectStore('messages').delete(k)),
    ...attKeys.map((k) => tx.objectStore('attachments').delete(k)),
  ])
  await tx.done
}

export async function clearAllConversations(): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['conversations', 'messages', 'attachments'], 'readwrite')
  await Promise.all([tx.objectStore('conversations').clear(), tx.objectStore('messages').clear(), tx.objectStore('attachments').clear()])
  await tx.done
}

/** Ids of conversations whose title or any message contains `query` (case-insensitive). */
export async function searchConversations(query: string): Promise<Set<string>> {
  const q = query.trim().toLowerCase()
  const hits = new Set<string>()
  if (!q) return hits
  const db = await getDb()
  for (const c of await db.getAll('conversations')) {
    if (c.title.toLowerCase().includes(q)) hits.add(c.id)
  }
  let cursor = await db.transaction('messages').store.openCursor()
  while (cursor) {
    const m = cursor.value
    if (!hits.has(m.conversationId) && m.content.toLowerCase().includes(q)) hits.add(m.conversationId)
    cursor = await cursor.continue()
  }
  return hits
}

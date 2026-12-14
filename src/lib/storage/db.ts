import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { ChatMessage, Conversation } from '../chat/types'

/** Binary attachments (images in Phase 3). Created now so no schema migration is needed later. */
export interface StoredAttachment {
  id: string
  conversationId: string
  messageId: string
  mimeType: string
  name: string
  size: number
  blob: Blob
  createdAt: number
}

interface LocalAiDB extends DBSchema {
  conversations: { key: string; value: Conversation; indexes: { 'by-updated': number } }
  messages: { key: string; value: ChatMessage; indexes: { 'by-conversation': string } }
  attachments: { key: string; value: StoredAttachment; indexes: { 'by-conversation': string; 'by-message': string } }
}

export const DB_NAME = 'my-local-ai'
const DB_VERSION = 1

let dbPromise: Promise<IDBPDatabase<LocalAiDB>> | null = null

export function getDb(): Promise<IDBPDatabase<LocalAiDB>> {
  dbPromise ??= openDB<LocalAiDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      const conv = db.createObjectStore('conversations', { keyPath: 'id' })
      conv.createIndex('by-updated', 'updatedAt')
      const msgs = db.createObjectStore('messages', { keyPath: 'id' })
      msgs.createIndex('by-conversation', 'conversationId')
      const att = db.createObjectStore('attachments', { keyPath: 'id' })
      att.createIndex('by-conversation', 'conversationId')
      att.createIndex('by-message', 'messageId')
    },
    blocking() {
      // Another tab is upgrading the schema: release our connection.
      void dbPromise?.then((db) => db.close())
      dbPromise = null
    },
  })
  return dbPromise
}

/** Test helper: drop the cached connection. */
export async function resetDbForTests(): Promise<void> {
  if (dbPromise) (await dbPromise).close()
  dbPromise = null
}

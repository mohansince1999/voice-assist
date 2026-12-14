import { describe, expect, it } from 'vitest'
import type { ChatMessage, Conversation } from '../src/lib/chat/types'
import * as repo from '../src/lib/storage/conversations'
import { getDb } from '../src/lib/storage/db'

const conv = (id: string, updatedAt: number, title = id): Conversation => ({
  id,
  title,
  titleSource: 'auto',
  createdAt: updatedAt,
  updatedAt,
  pinned: false,
  messageCount: 0,
})
const msg = (id: string, conversationId: string, createdAt: number, content: string, status: ChatMessage['status'] = 'done'): ChatMessage => ({
  id,
  conversationId,
  role: 'user',
  content,
  createdAt,
  status,
})

describe('conversation repository (IndexedDB)', () => {
  it('lists conversations newest first', async () => {
    await repo.saveConversation(conv('a', 1))
    await repo.saveConversation(conv('b', 3))
    await repo.saveConversation(conv('c', 2))
    expect((await repo.listConversations()).map((c) => c.id)).toEqual(['b', 'c', 'a'])
  })

  it('returns messages in order and recovers interrupted generations', async () => {
    await repo.saveMessage(msg('m2', 'a', 2, 'second', 'streaming'))
    await repo.saveMessage(msg('m1', 'a', 1, 'first'))
    await repo.saveMessage(msg('x', 'b', 1, 'other'))
    const msgs = await repo.getMessages('a')
    expect(msgs.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(msgs[1].status).toBe('stopped')
  })

  it('deletes a conversation with its messages and attachments', async () => {
    await repo.saveConversation(conv('a', 1))
    await repo.saveConversation(conv('b', 1))
    await repo.saveMessage(msg('m1', 'a', 1, 'x'))
    await repo.saveMessage(msg('m2', 'b', 1, 'y'))
    const db = await getDb()
    await db.put('attachments', { id: 'att1', conversationId: 'a', messageId: 'm1', mimeType: 'image/png', name: 'a.png', size: 1, blob: new Blob(['x']), createdAt: 1 })
    await repo.deleteConversation('a')
    expect((await repo.listConversations()).map((c) => c.id)).toEqual(['b'])
    expect(await repo.getMessages('a')).toEqual([])
    expect(await db.get('attachments', 'att1')).toBeUndefined()
    expect(await repo.getMessages('b')).toHaveLength(1)
  })

  it('deletes individual messages', async () => {
    await repo.saveMessage(msg('m1', 'a', 1, 'x'))
    await repo.saveMessage(msg('m2', 'a', 2, 'y'))
    await repo.deleteMessages(['m2'])
    expect((await repo.getMessages('a')).map((m) => m.id)).toEqual(['m1'])
  })

  it('searches titles and message content case-insensitively', async () => {
    await repo.saveConversation(conv('a', 1, 'Holiday plans'))
    await repo.saveConversation(conv('b', 1, 'Untitled'))
    await repo.saveConversation(conv('c', 1, 'Other'))
    await repo.saveMessage(msg('m1', 'b', 1, 'How do I use IndexedDB transactions?'))
    await repo.saveMessage(msg('m2', 'c', 1, 'வணக்கம் நண்பா'))
    expect([...(await repo.searchConversations('holiday'))]).toEqual(['a'])
    expect([...(await repo.searchConversations('indexeddb'))]).toEqual(['b'])
    expect([...(await repo.searchConversations('வணக்கம்'))]).toEqual(['c'])
    expect((await repo.searchConversations('   ')).size).toBe(0)
  })

  it('clears everything', async () => {
    await repo.saveConversation(conv('a', 1))
    await repo.saveMessage(msg('m1', 'a', 1, 'x'))
    await repo.clearAllConversations()
    expect(await repo.listConversations()).toEqual([])
    expect(await repo.getMessages('a')).toEqual([])
  })
})

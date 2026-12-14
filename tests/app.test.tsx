import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/app/App'
import * as repo from '../src/lib/storage/conversations'
import { DEFAULT_SETTINGS } from '../src/lib/storage/prefs'
import { useChatStore } from '../src/store/chatStore'
import { useOllamaStore } from '../src/store/ollamaStore'
import { useSettingsStore } from '../src/store/settingsStore'
import { useUiStore } from '../src/store/uiStore'
import { chunk, doneChunk, GEMMA4, jsonResponse, mockFetch, ndjsonResponse } from './helpers'

type Body = { model: string; messages: Array<{ role: string; content: string }>; stream?: boolean; options?: Record<string, unknown> }

/** Mock Ollama: streams scripted replies; non-streamed calls are title requests. */
function ollama(replies: string[][] = []) {
  const bodies: Body[] = []
  const fetchMock = mockFetch({
    '/api/version': () => jsonResponse({ version: '0.40.22' }),
    '/api/tags': () => jsonResponse({ models: [GEMMA4] }),
    '/api/ps': () => jsonResponse({ models: [{ name: 'gemma4:e4b', model: 'gemma4:e4b', size: 1 }] }),
    '/api/chat': (init) => {
      const body = JSON.parse(String(init?.body)) as Body
      bodies.push(body)
      if (body.stream === false) return jsonResponse({ model: body.model, created_at: '', done: true, message: { role: 'assistant', content: 'Greeting Exchange' } })
      return ndjsonResponse([...(replies.shift() ?? ['ok']).map((p) => chunk(p)), doneChunk({ eval_count: 10, eval_duration: 5e8 })])
    },
  })
  return { bodies, fetchMock }
}

function resetStores() {
  useChatStore.setState({ hydrated: false, storageError: null, conversations: [], messages: {}, activeId: null, busyId: null, loadingModel: null })
  useOllamaStore.setState({ status: 'checking', version: null, models: [], error: null })
  useSettingsStore.getState().update({ ...DEFAULT_SETTINGS })
  useUiStore.setState({ view: 'chat', sidebarOpen: true })
}

const composer = () => screen.getByRole('textbox', { name: 'Message' })
const assistantTexts = () => Array.from(document.querySelectorAll('[data-role="assistant"]')).map((el) => el.textContent ?? '')

beforeEach(resetStores)

describe('App (integration)', () => {
  it('chats with streaming, saves to IndexedDB and restores after a reload', async () => {
    const { bodies } = ollama([['Hello', '! How can ', 'I help?']])
    const user = userEvent.setup()
    const { unmount } = render(<App />)
    await screen.findByText('Ollama connected', {}, { timeout: 3000 })

    await user.type(composer(), 'Hi there{Enter}')
    await waitFor(() => expect(assistantTexts().join()).toContain('Hello! How can I help?'))
    expect(bodies[0].options).toMatchObject({ num_ctx: 8192 })
    // Smart title from the model.
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Greeting Exchange'))
    // Titles use the same num_ctx, so Ollama does not reload the model.
    expect(bodies.find((b) => b.stream === false)?.options).toMatchObject({ num_ctx: 8192 })

    unmount()
    resetStores()
    const user2 = userEvent.setup()
    render(<App />)
    const item = await screen.findByText('Greeting Exchange')
    await user2.click(item)
    expect(await screen.findByText('Hi there')).toBeInTheDocument()
    expect(assistantTexts().join()).toContain('Hello! How can I help?')
  })

  it('regenerates and edits messages from the chat bubbles', async () => {
    ollama([['First answer.'], ['Second answer.'], ['Edited answer.']])
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Ollama connected')
    await user.type(composer(), 'Question one{Enter}')
    await waitFor(() => expect(assistantTexts().join()).toContain('First answer.'))

    await user.click(screen.getByRole('button', { name: 'Regenerate response' }))
    await waitFor(() => expect(assistantTexts().join()).toContain('Second answer.'))
    expect(assistantTexts()).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Edit message' }))
    const editor = screen.getByRole('textbox', { name: 'Edit message' })
    await user.clear(editor)
    await user.type(editor, 'Question two{Enter}')
    await waitFor(() => expect(assistantTexts().join()).toContain('Edited answer.'))
    expect(screen.getByText('Question two')).toBeInTheDocument()
    expect(screen.queryByText('Question one')).toBeNull()
  })

  it('tells the user when old messages no longer fit the context window', async () => {
    const { bodies } = ollama([['Short reply.']])
    const now = Date.now()
    await repo.saveConversation({ id: 'c1', title: 'Long chat', titleSource: 'user', createdAt: now, updatedAt: now, pinned: false, messageCount: 6 })
    const long = 'word '.repeat(2000) // ~3.4K estimated tokens each
    for (let i = 0; i < 6; i++) {
      await repo.saveMessage({ id: `m${i}`, conversationId: 'c1', role: i % 2 ? 'assistant' : 'user', content: `${i}: ${long}`, createdAt: now + i, status: 'done' })
    }
    useSettingsStore.getState().update({ contextLength: 8192 })
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Ollama connected')
    await user.click(await screen.findByText('Long chat'))
    await screen.findAllByText(/^5: word/)
    await user.type(composer(), 'And now?{Enter}')
    await waitFor(() => expect(screen.getByText(/older messages not sent \(context limit\)/)).toBeInTheDocument())
    const sent = bodies.find((b) => b.stream !== false)!
    expect(sent.messages.at(-1)).toEqual({ role: 'user', content: 'And now?' })
    expect(sent.messages[0].role).toBe('user')
    expect(sent.messages.length).toBeLessThan(7)
  })

  it('shows a clear error and disables sending when Ollama is unreachable', async () => {
    mockFetch({})
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/Ollama/)
    expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument()
    expect(screen.getByText('Ollama is not reachable — check Settings.')).toBeInTheDocument()
  })

  it('searches, renames, pins and deletes conversations from the sidebar', async () => {
    ollama()
    const now = Date.now()
    await repo.saveConversation({ id: 'a', title: 'Tamil recipes', titleSource: 'user', createdAt: now, updatedAt: now, pinned: false, messageCount: 1 })
    await repo.saveMessage({ id: 'am', conversationId: 'a', role: 'user', content: 'How do I make sambar?', createdAt: now, status: 'done' })
    await repo.saveConversation({ id: 'b', title: 'Rust lifetimes', titleSource: 'user', createdAt: now - 1, updatedAt: now - 1, pinned: false, messageCount: 0 })
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Tamil recipes')

    await user.type(screen.getByRole('searchbox', { name: 'Search chats' }), 'sambar')
    await waitFor(() => expect(screen.queryByText('Rust lifetimes')).toBeNull())
    expect(screen.getByText('Tamil recipes')).toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox', { name: 'Search chats' }))
    await screen.findByText('Rust lifetimes')

    await user.click(screen.getByRole('button', { name: 'Options for “Rust lifetimes”' }))
    await user.click(screen.getByRole('menuitem', { name: /Pin/ }))
    expect(await screen.findByRole('heading', { name: 'Pinned' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Options for “Rust lifetimes”' }))
    await user.click(screen.getByRole('menuitem', { name: /Rename/ }))
    const title = screen.getByRole('textbox', { name: 'Conversation title' })
    await user.clear(title)
    await user.type(title, 'Borrow checker{Enter}')
    expect(await screen.findByText('Borrow checker')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Options for “Borrow checker”' }))
    await user.click(screen.getByRole('menuitem', { name: /Delete/ }))
    await user.click(screen.getByRole('menuitem', { name: /Click to confirm/ }))
    await waitFor(() => expect(screen.queryByText('Borrow checker')).toBeNull())
    expect((await repo.listConversations()).map((c) => c.id)).toEqual(['a'])
  })

  it('opens settings, applies the theme and context length, and lists models', async () => {
    ollama()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Ollama connected')
    await user.click(screen.getByRole('button', { name: /Settings/ }))
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()

    await user.click(within(screen.getByRole('radiogroup', { name: 'Theme' })).getByRole('radio', { name: /Dark/ }))
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    fireEvent.change(screen.getByDisplayValue('8K tokens'), { target: { value: '16384' } })
    expect(useSettingsStore.getState().settings.contextLength).toBe(16384)
    expect(JSON.parse(localStorage.getItem('mla.settings')!).contextLength).toBe(16384)

    expect(screen.getAllByText('gemma4:e4b').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Voice chat' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Back/ }))
    expect(await screen.findByRole('heading', { name: 'How can I help today?' })).toBeInTheDocument()
    act(() => useSettingsStore.getState().update({ theme: 'light' }))
  })
})

// Keep the test output free of the jsdom "not implemented" noise for scrollIntoView etc.
vi.stubGlobal('scrollTo', () => {})

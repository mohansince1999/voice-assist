import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelInfo } from '../src/lib/ollama/types'
import type { SttCallbacks } from '../src/lib/voice/stt/types'
import { DEFAULT_VOICE_SETTINGS, type VoiceSettings } from '../src/lib/voice/types'
import { chunk, doneChunk, jsonResponse, mockFetch, ndjsonResponse } from './helpers'

/** Fake speech engine: the test drives callbacks and decides each transcript. */
const engine = vi.hoisted(() => {
  const state = {
    starts: [] as Array<{ language: string; cb: SttCallbacks; session: { stop: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> } }>,
    transcripts: [] as string[],
  }
  return state
})
vi.mock('../src/lib/voice/stt', async (orig) => ({
  ...(await orig<typeof import('../src/lib/voice/stt')>()),
  createSttEngine: vi.fn(async () => ({
    id: 'ollama',
    label: 'fake',
    privacy: 'local',
    streaming: false,
    start: async (language: string, cb: SttCallbacks) => {
      const session = { stop: vi.fn(async () => engine.transcripts.shift() ?? ''), cancel: vi.fn() }
      engine.starts.push({ language, cb, session })
      return session
    },
  })),
}))
const watch = vi.hoisted(() => ({ watchForSpeech: vi.fn(async () => () => {}) }))
vi.mock('../src/lib/voice/audio/recorder', async (orig) => ({ ...(await orig<typeof import('../src/lib/voice/audio/recorder')>()), ...watch }))

const { useConversationStore, voiceSystemPrompt } = await import('../src/store/conversationStore')
const { useChatStore } = await import('../src/store/chatStore')
const { useSettingsStore } = await import('../src/store/settingsStore')
const { useOllamaStore } = await import('../src/store/ollamaStore')
const { useVoiceStore } = await import('../src/store/voiceStore')
const { VoiceConversation } = await import('../src/components/voice/VoiceConversation')
const initialVoiceState = useVoiceStore.getState()

const gemma: ModelInfo = { name: 'gemma4:e4b', sizeBytes: 1, capabilities: ['completion', 'vision', 'audio', 'thinking'] }
type Body = { model: string; messages: Array<{ role: string; content: string }>; think?: boolean; stream?: boolean }

function scriptReplies(replies: string[][]) {
  const bodies: Body[] = []
  mockFetch({
    '/api/ps': () => jsonResponse({ models: [{ name: 'gemma4:e4b', model: 'gemma4:e4b', size: 1 }] }),
    '/api/chat': (init) => {
      const body = JSON.parse(String(init?.body)) as Body
      if (body.stream === false) return jsonResponse({ model: body.model, created_at: '', done: true, message: { role: 'assistant', content: 'Title' } })
      bodies.push(body)
      return ndjsonResponse([...(replies.shift() ?? ['ok']).map((p) => chunk(p)), doneChunk()])
    },
  })
  return bodies
}

const setVoice = (patch: Partial<VoiceSettings>) =>
  useSettingsStore.getState().update({ voice: { ...useSettingsStore.getState().settings.voice, ...patch } })
const convo = () => useConversationStore.getState()
const lastStart = () => engine.starts.at(-1)!

/** Simulates the user saying `text` and pausing (hands-free end of turn). */
function say(text: string) {
  engine.transcripts.push(text)
  lastStart().cb.onSpeechStart?.()
  lastStart().cb.onAutoStop?.()
}

/** Replaces read-aloud with a controllable fake. */
function fakeSpeech() {
  const calls = { appends: [] as string[], ended: null as string | null, finish: null as null | (() => void) }
  useVoiceStore.setState({
    supported: true,
    voicesLoaded: true,
    voices: [{ uri: 'es', name: 'eSpeak English', lang: 'en-GB', local: true, isDefault: true }],
    loadVoices: async () => {},
    speakStream: async (_id, _voice, onEnd) => ({
      append: (t: string) => calls.appends.push(t),
      end: (t?: string) => {
        calls.ended = t ?? ''
        calls.finish = onEnd ?? null
      },
    }),
  })
  return calls
}

beforeEach(() => {
  useVoiceStore.setState({ ...initialVoiceState, speakingId: null })
  convo().end()
  engine.starts.length = 0
  engine.transcripts.length = 0
  watch.watchForSpeech.mockClear()
  useChatStore.setState({ conversations: [], messages: {}, activeId: null, busyId: null, loadingModel: null })
  useOllamaStore.setState({ models: [gemma] })
  useSettingsStore.getState().update({ selectedModel: 'gemma4:e4b', autoTitle: false, thinking: true, voice: { ...DEFAULT_VOICE_SETTINGS, autoSpeak: false } })
})

describe('voice conversation (hands-free)', () => {
  it('listens, sends the transcript with shared history, shows the reply and listens again', async () => {
    const bodies = scriptReplies([['Four', '.']])
    convo().start()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    expect(lastStart().cb.endpointing).toMatchObject({ silenceMs: 1200 })

    say('What is two plus two?')
    await vi.waitFor(() => expect(engine.starts).toHaveLength(2))
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))

    const s = useChatStore.getState()
    const msgs = s.messages[s.activeId!]
    expect(msgs.map((m) => [m.role, m.content])).toEqual([
      ['user', 'What is two plus two?'],
      ['assistant', 'Four.'],
    ])
    expect(msgs[0].via).toBe('voice')
    // Voice turns skip thinking and ask for speakable replies.
    expect(bodies[0].think).toBe(false)
    expect(bodies[0].messages[0]).toEqual({ role: 'system', content: voiceSystemPrompt('en') })
    expect(bodies[0].messages.at(-1)).toEqual({ role: 'user', content: 'What is two plus two?' })
  })

  it('speaks the reply as it streams and only listens again after it was spoken', async () => {
    const speech = fakeSpeech()
    setVoice({ autoSpeak: true })
    scriptReplies([['Hello there. ', 'How are you?']])
    convo().start()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    say('Hi')
    await vi.waitFor(() => expect(speech.ended).toBe('Hello there. How are you?'))
    expect(convo().phase).toBe('speaking')
    expect(engine.starts).toHaveLength(1)
    speech.finish!()
    await vi.waitFor(() => expect(engine.starts).toHaveLength(2))
    expect(convo().phase).toBe('listening')
  })

  it('interrupting stops the reply and starts listening at once', async () => {
    const speech = fakeSpeech()
    setVoice({ autoSpeak: true })
    scriptReplies([['A long answer. ', 'More words.']])
    convo().start()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    say('Tell me a story')
    await vi.waitFor(() => expect(speech.ended).not.toBeNull())
    const stopSpeech = vi.fn(() => useVoiceStore.setState({ speakingId: null }))
    useVoiceStore.setState({ speakingId: 'x', stop: stopSpeech })
    convo().toggle() // tap while speaking = interrupt
    expect(stopSpeech).toHaveBeenCalled()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    expect(engine.starts).toHaveLength(2)
    // The superseded reply finishing later must not start another turn.
    speech.finish!()
    await new Promise((r) => setTimeout(r, 20))
    expect(engine.starts).toHaveLength(2)
  })

  it('offers barge-in only when enabled', async () => {
    fakeSpeech()
    setVoice({ autoSpeak: true, bargeIn: true })
    scriptReplies([['Sure. ', 'Done.']])
    convo().start()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    say('Go')
    await vi.waitFor(() => expect(watch.watchForSpeech).toHaveBeenCalledOnce())
  })

  it('does not transcribe turns without speech, and pauses after two in a row', async () => {
    const fetchMock = scriptReplies([])
    convo().start()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    lastStart().cb.onAutoStop?.() // timeout, nothing heard
    await vi.waitFor(() => expect(engine.starts).toHaveLength(2))
    expect(engine.starts[0].session.cancel).toHaveBeenCalled()
    expect(engine.starts[0].session.stop).not.toHaveBeenCalled()
    expect(convo().notice).toMatch(/didn’t catch/)
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    lastStart().cb.onAutoStop?.()
    await vi.waitFor(() => expect(convo().phase).toBe('idle'))
    expect(convo().notice).toMatch(/Paused/)
    expect(fetchMock).toHaveLength(0)
  })

  it('shows reply errors and stops the loop', async () => {
    mockFetch({
      '/api/ps': () => jsonResponse({ models: [] }),
      '/api/chat': () => jsonResponse({ error: 'model failed to load' }, 500),
    })
    convo().start()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    say('Hello')
    await vi.waitFor(() => expect(convo().phase).toBe('idle'))
    expect(convo().error).toBeTruthy()
    expect(engine.starts).toHaveLength(1)
  })

  it('end() releases the microphone', async () => {
    convo().start()
    await vi.waitFor(() => expect(convo().phase).toBe('listening'))
    convo().end()
    expect(lastStart().session.cancel).toHaveBeenCalled()
    expect(convo().open).toBe(false)
  })
})

describe('voice conversation (push to talk)', () => {
  it('waits for the button, records while held and does not re-listen', async () => {
    setVoice({ conversationMode: 'ptt' })
    scriptReplies([['Yes.']])
    convo().start()
    expect(convo().phase).toBe('idle')
    expect(engine.starts).toHaveLength(0)

    engine.transcripts.push('Are you there?')
    convo().pressTalk()
    convo().releaseTalk() // released while the mic is still opening
    await vi.waitFor(() => expect(convo().phase).toBe('idle'))
    expect(engine.starts).toHaveLength(1)
    expect(engine.starts[0].cb.endpointing).toBeUndefined()
    expect(engine.starts[0].session.stop).toHaveBeenCalled()
    const s = useChatStore.getState()
    expect(s.messages[s.activeId!].at(-1)?.content).toBe('Yes.')
  })
})

describe('VoiceConversation screen', () => {
  it('shows state, switches mode and ends with Escape', async () => {
    render(<VoiceConversation />)
    convo().start()
    expect(await screen.findByRole('dialog', { name: 'Voice conversation' })).toBeInTheDocument()
    await vi.waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Listening/))
    expect(screen.getByText(/Mic: local/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: /Push to talk/ }))
    expect(useSettingsStore.getState().settings.voice.conversationMode).toBe('ptt')
    expect(convo().phase).toBe('idle')
    expect(screen.getByRole('status')).toHaveTextContent('Hold to talk')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(convo().open).toBe(false)
  })

  it('warns when replies cannot be spoken', async () => {
    useVoiceStore.setState({ supported: true, voicesLoaded: true, voices: [], loadVoices: async () => {} })
    setVoice({ autoSpeak: true })
    render(<VoiceConversation />)
    convo().start()
    expect(await screen.findByText(/No offline voice is available/)).toBeInTheDocument()
    expect(screen.getByText('Text replies')).toBeInTheDocument()
  })
})

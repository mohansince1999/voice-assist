import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Composer, type ComposerHandle } from '../src/components/composer/Composer'
import type { Dictation } from '../src/hooks/useDictation'

const dictation = (over: Partial<Dictation> = {}): Dictation => ({
  state: 'idle',
  level: 0,
  interim: '',
  error: null,
  privacy: null,
  startedAt: null,
  start: vi.fn(async () => {}),
  stop: vi.fn(async () => {}),
  cancel: vi.fn(),
  clearError: vi.fn(),
  ...over,
})

describe('Composer voice input', () => {
  it('starts dictation and cycles the language', async () => {
    const d = dictation()
    const cycle = vi.fn()
    render(<Composer onSend={() => {}} onStop={() => {}} busy={false} dictation={d} voiceLanguage="ta" onCycleLanguage={cycle} />)
    await userEvent.click(screen.getByRole('button', { name: 'Dictate (தமிழ்)' }))
    expect(d.start).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: /Voice input language: தமிழ்/ }))
    expect(cycle).toHaveBeenCalled()
  })

  it('shows live transcript, privacy badge and finish/cancel while listening', async () => {
    const d = dictation({ state: 'listening', interim: 'hello wor', privacy: 'local', startedAt: Date.now() })
    render(<Composer onSend={() => {}} onStop={() => {}} busy={false} dictation={d} />)
    expect(screen.getByText('hello wor')).toBeInTheDocument()
    expect(screen.getByText('Local')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send message', hidden: true })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Finish dictation' }))
    expect(d.stop).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel dictation' }))
    expect(d.cancel).toHaveBeenCalled()
  })

  it('labels cloud recognition clearly', () => {
    render(<Composer onSend={() => {}} onStop={() => {}} busy={false} dictation={dictation({ state: 'listening', privacy: 'cloud' })} />)
    expect(screen.getByText('Cloud')).toHaveAttribute('title', expect.stringMatching(/vendor’s servers/))
  })

  it('inserts a transcript into the draft for review before sending', async () => {
    const ref = createRef<ComposerHandle>()
    const onSend = vi.fn()
    render(<Composer onSend={onSend} onStop={() => {}} busy={false} handleRef={ref} dictation={dictation()} />)
    const box = screen.getByRole('textbox', { name: 'Message' })
    await userEvent.type(box, 'Note:')
    act(() => ref.current!.insert('call mom at six'))
    expect(box).toHaveValue('Note: call mom at six')
    expect(onSend).not.toHaveBeenCalled()
  })

  it('shows dictation errors', () => {
    render(<Composer onSend={() => {}} onStop={() => {}} busy={false} dictation={dictation({ error: 'Microphone access was blocked.' })} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Microphone access was blocked.')
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Composer } from '../src/components/composer/Composer'

function setup(props: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onSend = vi.fn()
  const onStop = vi.fn()
  render(<Composer onSend={onSend} onStop={onStop} busy={false} {...props} />)
  return { onSend, onStop, box: screen.getByRole('textbox', { name: 'Message' }) }
}

describe('Composer', () => {
  it('sends on Enter and clears the input', async () => {
    const { onSend, box } = setup()
    await userEvent.type(box, 'Hello there{Enter}')
    expect(onSend).toHaveBeenCalledWith('Hello there')
    expect(box).toHaveValue('')
  })

  it('inserts a newline on Shift+Enter without sending', async () => {
    const { onSend, box } = setup()
    await userEvent.type(box, 'line 1{Shift>}{Enter}{/Shift}line 2')
    expect(onSend).not.toHaveBeenCalled()
    expect(box).toHaveValue('line 1\nline 2')
  })

  it('does not send while an IME composition is active (e.g. Tamil input)', () => {
    const { onSend, box } = setup()
    fireEvent.change(box, { target: { value: 'வணக்கம்' } })
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    expect(onSend).not.toHaveBeenCalled()
  })

  it('ignores whitespace-only messages', async () => {
    const { onSend, box } = setup()
    await userEvent.type(box, '   {Enter}')
    expect(onSend).not.toHaveBeenCalled()
  })

  it('shows a Stop button while busy', async () => {
    const { onStop } = setup({ busy: true })
    await userEvent.click(screen.getByRole('button', { name: 'Stop generating' }))
    expect(onStop).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Send message' })).toBeNull()
  })

  it('disables sending and explains why', async () => {
    const { onSend, box } = setup({ disabled: true, disabledReason: 'Ollama is not reachable' })
    await userEvent.type(box, 'hi{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
    expect(screen.getByText('Ollama is not reachable')).toBeInTheDocument()
  })
})

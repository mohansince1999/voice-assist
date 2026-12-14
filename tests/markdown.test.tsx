import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Markdown } from '../src/components/chat/Markdown'

describe('Markdown', () => {
  it('renders GFM and highlights fenced code with a language label', () => {
    const { container } = render(<Markdown text={'# Title\n\n- **bold** item\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```ts\nconst x: number = 1\n```'} />)
    expect(screen.getByRole('heading', { name: 'Title' })).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByText('ts')).toBeInTheDocument()
    expect(container.querySelector('code.hljs .hljs-keyword')?.textContent).toBe('const')
  })

  it('copies raw code text', async () => {
    const user = userEvent.setup()
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<Markdown text={'```python\nprint("hi")\n```'} />)
    await user.click(screen.getByRole('button', { name: 'Copy code' }))
    expect(write).toHaveBeenCalledWith('print("hi")')
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('does not render raw HTML or load remote images', () => {
    const { container } = render(<Markdown text={'<script>alert(1)</script><b>x</b>\n\n![logo](https://example.com/a.png)'} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('[image: logo]')).toBeInTheDocument()
  })

  it('tolerates an unclosed code fence while streaming and unknown languages', () => {
    render(<Markdown text={'```notalang\npartial line'} />)
    expect(screen.getByText('partial line')).toBeInTheDocument()
  })
})

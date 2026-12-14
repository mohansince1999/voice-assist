import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Composer } from '../src/components/composer/Composer'
import { usePendingImages } from '../src/hooks/usePendingImages'
import type { ProcessedImage } from '../src/lib/images/process'
import { fakeImage } from './helpers'

const file = (name: string) => new File([new Uint8Array([1])], name, { type: 'image/png' })

describe('usePendingImages', () => {
  const process = async (f: File): Promise<ProcessedImage> => {
    if (f.name.startsWith('bad')) throw new Error(`${f.name} is not a valid JPG, PNG or WEBP image.`)
    return fakeImage(f.name)
  }

  it('adds valid images, reports invalid ones, and enforces the 4-image limit', async () => {
    const { result } = renderHook(() => usePendingImages(process))
    await act(() => result.current.add([file('a.png'), file('bad.png'), file('b.png')]))
    expect(result.current.images.map((i) => i.id)).toEqual(['a.png', 'b.png'])
    expect(result.current.errors).toEqual(['bad.png is not a valid JPG, PNG or WEBP image.'])

    await act(() => result.current.add([file('c.png'), file('d.png'), file('e.png')]))
    expect(result.current.images).toHaveLength(4)
    expect(result.current.errors[0]).toMatch(/up to 4 images/)

    act(() => result.current.remove('a.png'))
    expect(result.current.images).toHaveLength(3)

    let taken: ProcessedImage[] = []
    act(() => {
      taken = result.current.take()
    })
    expect(taken.map((t) => t.id)).toEqual(['b.png', 'c.png', 'd.png'])
    expect(taken[0]).not.toHaveProperty('previewUrl')
    expect(result.current.images).toEqual([])
  })
})

describe('Composer attachments', () => {
  it('opens the file picker and forwards selected files', async () => {
    const onFiles = vi.fn()
    render(<Composer onSend={() => {}} onStop={() => {}} busy={false} onFiles={onFiles} />)
    const input = screen.getByTestId('image-input') as HTMLInputElement
    await userEvent.upload(input, [file('x.png')])
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'x.png' })])
  })

  it('accepts pasted images', () => {
    const onFiles = vi.fn()
    render(<Composer onSend={() => {}} onStop={() => {}} busy={false} onFiles={onFiles} />)
    fireEvent.paste(screen.getByRole('textbox', { name: 'Message' }), { clipboardData: { files: [file('shot.png')] } })
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'shot.png' })])
  })

  it('can send with only an image attached', async () => {
    const onSend = vi.fn()
    render(<Composer onSend={onSend} onStop={() => {}} busy={false} onFiles={() => {}} attachmentCount={1} />)
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Ask about the image…')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(onSend).toHaveBeenCalledWith('')
  })
})

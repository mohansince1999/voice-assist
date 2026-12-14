import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '../src/components/composer/Composer'
import { Vad } from '../src/lib/voice/audio/vad'
import { SpeechPlayer } from '../src/lib/voice/tts/player'
import { settledLength, toSpeakable } from '../src/lib/voice/tts/text'
import { DEFAULT_VOICE_SETTINGS, sanitizeVoiceSettings } from '../src/lib/voice/types'

/** Feeds `level` every 20 ms from `from` to `to` and returns the events. */
function run(vad: Vad, level: number, from: number, to: number) {
  const events: Array<[number, string]> = []
  for (let t = from; t < to; t += 20) {
    const e = vad.push(level, t)
    if (e) events.push([t, e])
  }
  return events
}

describe('Vad', () => {
  it('detects the start and the end of a turn', () => {
    const vad = new Vad({ silenceMs: 1000, minSpeechMs: 150 })
    expect(run(vad, 0.01, 0, 500)).toEqual([])
    const start = run(vad, 0.4, 500, 1500)
    expect(start).toHaveLength(1)
    expect(start[0][1]).toBe('speech-start')
    expect(start[0][0]).toBeGreaterThanOrEqual(650)
    // Short pauses inside speech do not end the turn.
    expect(run(vad, 0.01, 1500, 2200)).toEqual([])
    expect(run(vad, 0.4, 2200, 2600)).toEqual([])
    const end = run(vad, 0.01, 2600, 4000)
    expect(end).toEqual([[3600, 'speech-end']])
    // Done: further input is ignored.
    expect(run(vad, 0.5, 4000, 5000)).toEqual([])
  })

  it('ignores clicks shorter than the minimum speech time', () => {
    const vad = new Vad({ minSpeechMs: 200 })
    expect(run(vad, 0.5, 0, 100)).toEqual([])
    expect(run(vad, 0.01, 100, 400)).toEqual([])
    expect(vad.heard).toBe(false)
  })

  it('reports no speech after the timeout', () => {
    const vad = new Vad({ noSpeechMs: 3000 })
    expect(run(vad, 0.01, 0, 4000)).toEqual([[3000, 'no-speech']])
  })

  it('adapts to steady background noise', () => {
    const vad = new Vad()
    run(vad, 0.08, 0, 100) // too short to count, raises the floor a little
    run(vad, 0.05, 100, 5000) // noisy room
    expect(vad.threshold).toBeGreaterThan(0.1)
    expect(vad.heard).toBe(false)
  })
})

describe('settledLength', () => {
  it('only releases complete sentences and lines', () => {
    expect(settledLength('Hello there')).toBe(0)
    expect(settledLength('Hello there. How')).toBe('Hello there.'.length)
    expect(settledLength('Line one\nLine')).toBe('Line one\n'.length)
    expect(settledLength('Done!')).toBe(0) // nothing has followed it yet
  })
  it('never cuts into an open code block', () => {
    const raw = 'Try this. ```js\nconst a = 1. b'
    expect(settledLength(raw)).toBe('Try this.'.length)
    expect(settledLength(raw + '\n``` After. x')).toBe((raw + '\n``` After.').length)
  })
  it('drops stray emphasis markers in pieces', () => {
    expect(toSpeakable('**Bold start')).toBe('Bold start')
  })
})

class FakeSynth {
  spoken: string[] = []
  current: SpeechSynthesisUtterance | null = null
  speak(u: SpeechSynthesisUtterance) {
    this.spoken.push(u.text)
    this.current = u
  }
  cancel() {
    const u = this.current
    this.current = null
    u?.onerror?.({ error: 'interrupted' } as SpeechSynthesisErrorEvent)
  }
  finish() {
    const u = this.current
    this.current = null
    u?.onend?.({} as SpeechSynthesisEvent)
  }
}
class FakeUtterance {
  text: string
  voice: unknown = null
  lang = ''
  rate = 1
  onend: ((e: unknown) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  constructor(text: string) {
    this.text = text
  }
}

describe('SpeechPlayer streaming', () => {
  beforeEach(() => vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance))
  const voice = { lang: 'en-IN' } as SpeechSynthesisVoice

  it('starts speaking at the first complete sentence and waits for more text', () => {
    const synth = new FakeSynth()
    const onEnd = vi.fn()
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.begin({ rate: 1, voiceFor: () => voice, onEnd })
    p.append('The answer')
    expect(synth.spoken).toEqual([])
    p.append('The answer is four. It is')
    expect(synth.spoken).toEqual(['The answer is four.'])
    synth.finish() // queue empty, stream still open
    expect(p.state).toBe('speaking')
    expect(onEnd).not.toHaveBeenCalled()
    p.append('The answer is four. It is simple. Bye')
    expect(synth.spoken.at(-1)).toBe('It is simple.')
    p.end('The answer is four. It is simple. Bye')
    synth.finish()
    expect(synth.spoken.at(-1)).toBe('Bye')
    synth.finish()
    expect(onEnd).toHaveBeenCalledOnce()
    expect(p.state).toBe('idle')
  })

  it('ends immediately when a streamed reply has nothing speakable', () => {
    const onEnd = vi.fn()
    const synth = new FakeSynth()
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.begin({ rate: 1, voiceFor: () => voice, onEnd })
    p.end('🎉 👍')
    expect(synth.spoken).toEqual([])
    expect(onEnd).toHaveBeenCalledOnce()
    expect(p.state).toBe('idle')
  })

  it('skips sentences the engine rejects instead of getting stuck', async () => {
    const onEnd = vi.fn()
    const synth = { speak: () => { throw new TypeError('bad voice') }, cancel: () => {} }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.speak('One. Two.', { rate: 1, voiceFor: () => voice, onEnd })
    await vi.waitFor(() => expect(onEnd).toHaveBeenCalledOnce())
    expect(p.state).toBe('idle')
    warn.mockRestore()
  })

  it('stop() during a stream drops later text', () => {
    const synth = new FakeSynth()
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.begin({ rate: 1, voiceFor: () => voice })
    p.append('One. Two')
    p.stop()
    p.append('One. Two. Three.')
    p.end()
    expect(synth.spoken).toEqual(['One.'])
    expect(p.state).toBe('idle')
  })
})

describe('voice chat settings', () => {
  it('defaults to hands-free without barge-in and validates values', () => {
    expect(DEFAULT_VOICE_SETTINGS).toMatchObject({ conversationMode: 'handsfree', bargeIn: false, endSilenceMs: 1200 })
    expect(sanitizeVoiceSettings({ conversationMode: 'ptt', bargeIn: true, endSilenceMs: 2000 })).toMatchObject({ conversationMode: 'ptt', bargeIn: true, endSilenceMs: 2000 })
    expect(sanitizeVoiceSettings({ conversationMode: 'x', endSilenceMs: 5 })).toMatchObject({ conversationMode: 'handsfree', endSilenceMs: 1200 })
  })
})

describe('Composer voice chat button', () => {
  it('replaces Send while the draft is empty', () => {
    const onVoiceChat = vi.fn()
    render(<Composer onSend={() => {}} onStop={() => {}} busy={false} onVoiceChat={onVoiceChat} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start voice chat' }))
    expect(onVoiceChat).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'hi' } })
    expect(screen.queryByRole('button', { name: 'Start voice chat' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  })
})

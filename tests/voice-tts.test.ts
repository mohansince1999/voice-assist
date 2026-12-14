import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SpeechPlayer } from '../src/lib/voice/tts/player'
import { chunkLanguage, splitIntoChunks, toSpeakable } from '../src/lib/voice/tts/text'
import { pickVoice, type VoiceInfo } from '../src/lib/voice/tts/voices'

describe('toSpeakable', () => {
  it('removes markdown syntax, code and links', () => {
    const md = '# Title\n\nSome **bold** and `code` text.\n\n```js\nconsole.log(1)\n```\n\n- item one\n- [docs](https://x.test)\n\n> quoted 🎉'
    expect(toSpeakable(md)).toBe('Title\nSome bold and code text.\n(code block omitted)\nitem one\ndocs\nquoted')
  })
  it('reads tables as comma-separated rows', () => {
    expect(toSpeakable('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('a, b\n1, 2')
  })
})

describe('splitIntoChunks', () => {
  it('assigns a language per sentence by majority script', () => {
    expect(chunkLanguage('வணக்கம் Ravi')).toBe('ta')
    expect(chunkLanguage('Meeting at 5 மணி')).toBe('en')
    const chunks = splitIntoChunks('Here is the translation. காலை வணக்கம், எப்படி இருக்கீங்க? Hope that helps!')
    expect(chunks.map((c) => c.lang)).toEqual(['en', 'ta', 'en'])
  })

  it('splits long sentences at word boundaries', () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ') + '.'
    const chunks = splitIntoChunks(long, 100)
    expect(chunks.length).toBeGreaterThan(3)
    expect(chunks.every((c) => c.text.length <= 100)).toBe(true)
    expect(chunks.map((c) => c.text).join(' ')).toBe(long)
  })

  it('merges tiny sentences and drops punctuation-only fragments', () => {
    expect(splitIntoChunks('Hi. Ok. Sure!')).toEqual([{ text: 'Hi. Ok. Sure!', lang: 'en' }])
    expect(splitIntoChunks('... — !')).toEqual([])
  })
})

describe('pickVoice', () => {
  const v = (name: string, lang: string, local: boolean, isDefault = false): VoiceInfo => ({ uri: name, name, lang, local, isDefault })
  const voices = [v('Google US English', 'en-US', false), v('eSpeak English', 'en-GB', true), v('eSpeak Indian English', 'en-IN', true), v('Google Tamil', 'ta-IN', false)]

  it('prefers local voices, Indian variants first', () => {
    expect(pickVoice('en', voices, { preferred: null, allowOnline: true })?.name).toBe('eSpeak Indian English')
  })
  it('never picks an online voice unless allowed', () => {
    expect(pickVoice('ta', voices, { preferred: null, allowOnline: false })).toBeNull()
    expect(pickVoice('ta', voices, { preferred: null, allowOnline: true })?.name).toBe('Google Tamil')
    expect(pickVoice('en', voices, { preferred: 'Google US English', allowOnline: false })?.name).toBe('eSpeak Indian English')
  })
  it('honours the user choice when permitted', () => {
    expect(pickVoice('en', voices, { preferred: 'eSpeak English', allowOnline: false })?.name).toBe('eSpeak English')
  })
  it('matches Tamil voices by name when lang is generic', () => {
    expect(pickVoice('ta', [v('espeak-ng Tamil', 'ta', true)], { preferred: null, allowOnline: false })?.name).toBe('espeak-ng Tamil')
  })
})

/** Minimal speechSynthesis fake: utterances finish only when the test calls `finish()`. */
class FakeSynth {
  spoken: SpeechSynthesisUtterance[] = []
  current: SpeechSynthesisUtterance | null = null
  speak(u: SpeechSynthesisUtterance) {
    this.spoken.push(u)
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

describe('SpeechPlayer', () => {
  beforeEach(() => vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance))
  const enVoice = { lang: 'en-IN', name: 'en' } as SpeechSynthesisVoice
  const taVoice = { lang: 'ta-IN', name: 'ta' } as SpeechSynthesisVoice
  const text = 'First sentence is here. இரண்டாவது வாக்கியம் இங்கே. Third sentence is here.'

  it('speaks chunks in order with the right voice and rate', () => {
    const synth = new FakeSynth()
    const onEnd = vi.fn()
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.speak(text, { rate: 1.5, voiceFor: (l) => (l === 'ta' ? taVoice : enVoice), onEnd })
    expect(p.state).toBe('speaking')
    synth.finish()
    synth.finish()
    synth.finish()
    expect(synth.spoken.map((u) => [u.text, u.voice, u.rate])).toEqual([
      ['First sentence is here.', enVoice, 1.5],
      ['இரண்டாவது வாக்கியம் இங்கே.', taVoice, 1.5],
      ['Third sentence is here.', enVoice, 1.5],
    ])
    expect(onEnd).toHaveBeenCalledOnce()
    expect(p.state).toBe('idle')
  })

  it('pauses by cancelling and resumes the same sentence', () => {
    const synth = new FakeSynth()
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.speak(text, { rate: 1, voiceFor: () => enVoice })
    synth.finish()
    p.pause()
    expect(p.state).toBe('paused')
    expect(synth.spoken).toHaveLength(2)
    p.resume()
    expect(synth.spoken.at(-1)?.text).toBe('இரண்டாவது வாக்கியம் இங்கே.')
    expect(p.state).toBe('speaking')
  })

  it('stops and ignores late events', () => {
    const synth = new FakeSynth()
    const onEnd = vi.fn()
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.speak(text, { rate: 1, voiceFor: () => enVoice, onEnd })
    p.stop()
    synth.finish()
    expect(p.state).toBe('idle')
    expect(synth.spoken).toHaveLength(1)
    expect(onEnd).not.toHaveBeenCalled()
  })

  it('skips chunks without a voice and reports the language', () => {
    const synth = new FakeSynth()
    const missing = vi.fn()
    const p = new SpeechPlayer(synth as unknown as SpeechSynthesis)
    p.speak(text, { rate: 1, voiceFor: (l) => (l === 'ta' ? null : enVoice), onMissingVoice: missing })
    synth.finish()
    expect(missing).toHaveBeenCalledWith('ta')
    expect(synth.spoken.map((u) => u.text)).toEqual(['First sentence is here.', 'Third sentence is here.'])
  })
})

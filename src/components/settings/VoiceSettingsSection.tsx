import { Check, CircleAlert, Cloud, Cpu, Download, LoaderCircle, Lock, Play, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useVoiceCapabilities } from '../../hooks/useVoiceCapabilities'
import { cn } from '../../lib/utils/format'
import { audioModels, resolveSttModel } from '../../lib/voice/stt'
import { installOnDevice } from '../../lib/voice/stt/webSpeech'
import { getPiperEngine, PIPER_VOICE_ID, piperSpeakers } from '../../lib/voice/tts/piper/engine'
import { pickVoice, voicesFor, type VoiceInfo } from '../../lib/voice/tts/voices'
import { END_SILENCE_OPTIONS, SPEECH_LANGUAGE_LABEL, type SpeechLanguage, type VoiceSettings } from '../../lib/voice/types'
import { useOllamaStore } from '../../store/ollamaStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useVoiceStore } from '../../store/voiceStore'

const SAMPLE = {
  en: 'Hello! This is My Local AI, speaking from your own computer.',
  ta: 'வணக்கம்! நான் உங்கள் கணினியில் இயங்கும் AI உதவியாளர்.',
}

function Row({ ok, warn, label, detail }: { ok: boolean; warn?: boolean; label: string; detail: ReactNode }) {
  return (
    <li className="flex items-start gap-2 py-1.5 text-sm">
      {ok ? (
        <Check size={16} className="mt-0.5 shrink-0 text-success" aria-label="Available" />
      ) : warn ? (
        <CircleAlert size={16} className="mt-0.5 shrink-0 text-warning" aria-label="Limited" />
      ) : (
        <X size={16} className="mt-0.5 shrink-0 text-danger" aria-label="Not available" />
      )}
      <span>
        <span className="font-medium">{label}</span> <span className="text-muted">— {detail}</span>
      </span>
    </li>
  )
}

function VoiceSelect({
  lang,
  voices,
  value,
  allowOnline,
  piper,
  onChange,
}: {
  lang: 'en' | 'ta'
  voices: VoiceInfo[]
  value: string | null
  allowOnline: boolean
  /** The bundled Piper voice is installed (Tamil only). */
  piper?: boolean
  onChange: (v: string | null) => void
}) {
  const list = voicesFor(lang, voices)
  const local = list.filter((v) => v.local)
  const online = list.filter((v) => !v.local)
  const auto = piper ? { name: 'Piper, offline' } : pickVoice(lang, voices, { preferred: null, allowOnline })
  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      aria-label={lang === 'ta' ? 'Tamil voice' : 'English voice'}
      className="w-full rounded-lg border border-border bg-bg px-2 py-1.5 text-sm"
    >
      <option value="">Automatic{auto ? ` (${auto.name})` : ' — none available'}</option>
      {(local.length > 0 || piper) && (
        <optgroup label="Offline (on this device)">
          {piper && <option value={PIPER_VOICE_ID}>Piper · Tamil (bundled with this app)</option>}
          {local.map((v) => (
            <option key={v.uri} value={v.uri}>
              {v.name} · {v.lang}
            </option>
          ))}
        </optgroup>
      )}
      {online.length > 0 && (
        <optgroup label={allowOnline ? 'Online (sent to a server)' : 'Online — enable “Allow online voices”'}>
          {online.map((v) => (
            <option key={v.uri} value={v.uri} disabled={!allowOnline}>
              {v.name} · {v.lang}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
}

export function VoiceSettingsSection() {
  const { settings, update } = useSettingsStore()
  const voice = settings.voice
  const setVoice = (patch: Partial<VoiceSettings>) => update({ voice: { ...voice, ...patch } })
  const models = useOllamaStore((s) => s.models)
  const { voices, voicesLoaded, loadVoices, speak, stop, speakingId, notice, piperStatus, piperError } = useVoiceStore()
  const { caps, refresh } = useVoiceCapabilities()
  const [installing, setInstalling] = useState<SpeechLanguage | null>(null)
  const [installMsg, setInstallMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!voicesLoaded) void loadVoices()
  }, [voicesLoaded, loadVoices])

  const audio = audioModels(models)
  const sttModel = resolveSttModel(models, voice.sttModel)
  const localVoices = voices.filter((v) => v.local)
  const enLocal = voicesFor('en', localVoices)
  const taLocal = voicesFor('ta', localVoices)
  const taOnline = voicesFor('ta', voices.filter((v) => !v.local))
  const piperInstalled = piperStatus !== 'unknown' && piperStatus !== 'missing'
  const usesPiper = piperInstalled && (voice.ttsVoiceTa === null || voice.ttsVoiceTa === PIPER_VOICE_ID)
  const speakers = piperSpeakers(piperInstalled ? getPiperEngine().config : null)
  const lang = voice.sttLanguage
  const od = caps?.onDevice[lang]

  return (
    <div className="space-y-6">
      {/* What actually works here */}
      <div>
        <h3 className="mb-1 text-sm font-semibold">Detected in this browser</h3>
        {!caps || !voicesLoaded ? (
          <p className="flex items-center gap-2 text-sm text-muted">
            <LoaderCircle size={14} className="animate-spin" /> Checking…
          </p>
        ) : (
          <ul>
            <Row
              ok={caps.canRecord && caps.secure && caps.mic !== 'denied'}
              warn={caps.mic === 'prompt' || caps.mic === 'unknown'}
              label="Microphone"
              detail={
                !caps.secure
                  ? 'needs https:// or localhost'
                  : !caps.canRecord
                    ? 'recording not supported'
                    : caps.mic === 'denied'
                      ? 'blocked — allow it in the address bar’s site settings'
                      : caps.mic === 'granted'
                        ? 'allowed'
                        : 'will ask for permission on first use'
              }
            />
            <Row
              ok={!!sttModel}
              label="Local speech-to-text"
              detail={sttModel ? `${sttModel.name} (audio input via Ollama, stays on this computer)` : 'no installed Ollama model reports audio support'}
            />
            <Row
              ok={caps.recognition && od === 'available'}
              warn={caps.recognition && od !== 'available'}
              label="Browser speech recognition"
              detail={
                !caps.recognition
                  ? 'not supported in this browser'
                  : `on-device for ${SPEECH_LANGUAGE_LABEL[lang]}: ${od === 'available' ? 'installed' : od === 'downloadable' ? 'not installed (downloadable)' : od === 'unknown' ? 'unknown' : od}; otherwise uses the vendor’s cloud`
              }
            />
            <Row ok={enLocal.length > 0} label="Offline English voices" detail={enLocal.length ? `${enLocal.length} found` : 'none found'} />
            <Row
              ok={taLocal.length > 0}
              warn={taLocal.length === 0 && taOnline.length > 0}
              label="Offline Tamil voices"
              detail={taLocal.length ? `${taLocal.length} found (${taLocal[0].name})` : taOnline.length ? `none offline; ${taOnline.length} online` : 'none in this browser'}
            />
            <Row
              ok={piperInstalled && piperStatus !== 'error'}
              warn={piperStatus === 'error'}
              label="Offline Tamil voice (Piper)"
              detail={
                !piperInstalled
                  ? 'not installed (see README)'
                  : piperStatus === 'error'
                    ? `failed to load: ${piperError}`
                    : piperStatus === 'ready'
                      ? 'loaded, runs in this browser'
                      : piperStatus === 'loading'
                        ? 'loading…'
                        : `installed, ${speakers.length} speakers; loads on first use`
              }
            />
          </ul>
        )}
        <button type="button" onClick={refresh} className="mt-1 text-xs text-muted underline-offset-2 hover:text-fg hover:underline">
          Check again
        </button>
      </div>

      {/* Speech to text */}
      <div>
        <h3 className="mb-2 text-sm font-semibold">Speech to text</h3>
        <div role="radiogroup" aria-label="Speech-to-text engine" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { id: 'ollama', title: 'Local (Ollama)', Icon: Lock, hint: 'Audio is transcribed by your Ollama model. Works offline.' },
              { id: 'webspeech', title: 'Browser', Icon: Cloud, hint: 'Live captions. Uses the browser vendor’s servers unless on-device is installed.' },
            ] as const
          ).map(({ id, title, Icon, hint }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={voice.sttEngine === id}
              onClick={() => setVoice({ sttEngine: id })}
              className={cn('rounded-xl border px-3 py-2.5 text-left text-sm', voice.sttEngine === id ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-2')}
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Icon size={14} aria-hidden="true" /> {title}
              </span>
              <span className="block text-xs text-muted">{hint}</span>
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block font-medium">Language</span>
            <select
              value={voice.sttLanguage}
              onChange={(e) => setVoice({ sttLanguage: e.target.value as SpeechLanguage })}
              className="w-full rounded-lg border border-border bg-bg px-2 py-1.5 text-sm"
            >
              <option value="en">English</option>
              <option value="ta">தமிழ் (Tamil)</option>
              <option value="tanglish">Tanglish (Tamil in English letters)</option>
            </select>
          </label>
          {voice.sttEngine === 'ollama' && (
            <label className="text-sm">
              <span className="mb-1 block font-medium">Audio model</span>
              <select
                value={sttModel?.name ?? ''}
                onChange={(e) => setVoice({ sttModel: e.target.value || null })}
                disabled={!audio.length}
                className="w-full rounded-lg border border-border bg-bg px-2 py-1.5 text-sm"
              >
                {!audio.length && <option value="">No audio-capable model installed</option>}
                {audio.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {voice.sttEngine === 'ollama' && (
          <p className="mt-2 text-xs text-muted">
            Tested on this machine: English transcription is accurate. Tamil and Tanglish accuracy has not been verified with a real voice yet — please check the
            preview before sending. Clips are limited to 30 seconds.
          </p>
        )}

        {voice.sttEngine === 'webspeech' && (
          <div className="mt-3 space-y-3 rounded-xl bg-surface-2 p-3 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={voice.webSpeechOnDevice} onChange={(e) => setVoice({ webSpeechOnDevice: e.target.checked })} className="mt-1 accent-[var(--accent)]" />
              <span>
                <span className="font-medium">Prefer on-device recognition</span>
                <span className="block text-xs text-muted">Used only when the browser reports the language pack as installed.</span>
              </span>
            </label>
            {od === 'downloadable' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted">The browser offers an on-device {SPEECH_LANGUAGE_LABEL[lang]} pack (downloaded by the browser from its vendor).</span>
                <button
                  type="button"
                  disabled={installing !== null}
                  onClick={async () => {
                    setInstalling(lang)
                    setInstallMsg(null)
                    try {
                      const ok = await installOnDevice(lang)
                      setInstallMsg(ok ? 'Installed.' : 'The browser did not install the pack.')
                    } catch (err) {
                      setInstallMsg(err instanceof Error ? err.message : 'Install failed.')
                    } finally {
                      setInstalling(null)
                      refresh()
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-bg px-2 py-1 hover:bg-surface"
                >
                  {installing ? <LoaderCircle size={12} className="animate-spin" /> : <Download size={12} />} Download pack
                </button>
                {installMsg && <span>{installMsg}</span>}
              </div>
            )}
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={voice.webSpeechAllowed} onChange={(e) => setVoice({ webSpeechAllowed: e.target.checked })} className="mt-1 accent-[var(--accent)]" />
              <span>
                <span className="font-medium">Allow cloud recognition</span>
                <span className="block text-xs text-muted">
                  When on-device isn’t available, your voice is sent to the browser vendor (Google for Chrome). Requires internet. Off by default.
                </span>
              </span>
            </label>
          </div>
        )}
      </div>

      {/* Text to speech */}
      <div>
        <h3 className="mb-2 text-sm font-semibold">Text to speech</h3>
        <label className="mb-3 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={voice.ttsAllowOnline} onChange={(e) => setVoice({ ttsAllowOnline: e.target.checked })} className="mt-1 accent-[var(--accent)]" />
          <span>
            <span className="font-medium">Allow online voices</span>
            <span className="block text-xs text-muted">Voices like “Google US English” send the text to a server. Off by default; offline voices are always preferred.</span>
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['en', 'ta'] as const).map((l) => (
            <div key={l} className="text-sm">
              <span className="mb-1 block font-medium">{l === 'en' ? 'English voice' : 'Tamil voice'}</span>
              <div className="flex gap-2">
                <VoiceSelect
                  lang={l}
                  voices={voices}
                  value={l === 'en' ? voice.ttsVoiceEn : voice.ttsVoiceTa}
                  allowOnline={voice.ttsAllowOnline}
                  piper={l === 'ta' && piperInstalled}
                  onChange={(v) => setVoice(l === 'en' ? { ttsVoiceEn: v } : { ttsVoiceTa: v })}
                />
                <button
                  type="button"
                  onClick={() => (speakingId === `test-${l}` ? stop() : void speak(`test-${l}`, SAMPLE[l], voice))}
                  aria-label={`Test ${l === 'en' ? 'English' : 'Tamil'} voice`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 text-xs hover:bg-surface-2"
                >
                  <Play size={12} /> {speakingId === `test-${l}` ? 'Stop' : 'Test'}
                </button>
              </div>
            </div>
          ))}
        </div>
        {usesPiper && speakers.length > 1 && (
          <label className="mt-3 flex items-center justify-between gap-4 text-sm">
            <span>
              <span className="block font-medium">Tamil speaker</span>
              <span className="block text-xs text-muted">The Piper voice was recorded by {speakers.length} people. Pick the one you like.</span>
            </span>
            <select
              value={voice.piperSpeaker}
              onChange={(e) => setVoice({ piperSpeaker: Number(e.target.value) })}
              aria-label="Tamil speaker"
              className="rounded-lg border border-border bg-bg px-2 py-1.5 text-sm"
            >
              {speakers.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {notice && <p className="mt-2 text-xs text-warning">{notice}</p>}
        <label className="mt-3 block text-sm">
          <span className="mb-1 flex justify-between font-medium">
            Speed <span className="font-normal text-muted">{voice.ttsRate.toFixed(2)}×</span>
          </span>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.05}
            value={voice.ttsRate}
            onChange={(e) => setVoice({ ttsRate: Number(e.target.value) })}
            aria-label="Speech speed"
            className="w-full accent-[var(--accent)]"
          />
        </label>
      </div>

      {/* Voice conversation */}
      <div>
        <h3 className="mb-2 text-sm font-semibold">Voice chat</h3>
        <div role="radiogroup" aria-label="Voice chat mode" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { value: 'handsfree', label: 'Hands-free', hint: 'Talk naturally; a short pause ends your turn' },
              { value: 'ptt', label: 'Push to talk', hint: 'Hold the button or Space while you speak' },
            ] as const
          ).map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={voice.conversationMode === o.value}
              onClick={() => setVoice({ conversationMode: o.value })}
              className={cn(
                'rounded-xl border px-3 py-2 text-left text-sm transition-colors',
                voice.conversationMode === o.value ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-2',
              )}
            >
              <span className="block font-medium">{o.label}</span>
              <span className="block text-xs text-muted">{o.hint}</span>
            </button>
          ))}
        </div>
        <label className="mt-3 flex items-center justify-between gap-4 text-sm">
          <span>
            <span className="block font-medium">Pause that ends your turn</span>
            <span className="block text-xs text-muted">Hands-free only. Longer gives you time to think mid-sentence.</span>
          </span>
          <select
            value={voice.endSilenceMs}
            onChange={(e) => setVoice({ endSilenceMs: Number(e.target.value) })}
            className="rounded-lg border border-border bg-bg px-2 py-1.5 text-sm"
          >
            {END_SILENCE_OPTIONS.map((ms) => (
              <option key={ms} value={ms}>
                {ms / 1000} s
              </option>
            ))}
          </select>
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={voice.autoSpeak} onChange={(e) => setVoice({ autoSpeak: e.target.checked })} className="mt-1 accent-[var(--accent)]" />
          <span>
            <span className="font-medium">Speak replies</span>
            <span className="block text-xs text-muted">Read each reply aloud as it is written. Off shows replies as text only.</span>
          </span>
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={voice.bargeIn} onChange={(e) => setVoice({ bargeIn: e.target.checked })} className="mt-1 accent-[var(--accent)]" />
          <span>
            <span className="font-medium">Interrupt by speaking</span>
            <span className="block text-xs text-muted">
              Hands-free only. Keeps the microphone open while the AI speaks. Use headphones — through speakers the AI can interrupt itself, because
              browser speech is not echo-cancelled. You can always interrupt with a tap or Space.
            </span>
          </span>
        </label>
      </div>

      <div className="rounded-xl border border-dashed border-border p-3 text-xs text-muted">
        <p className="mb-1 flex items-center gap-1.5 font-medium text-fg">
          <Cpu size={13} aria-hidden="true" /> Optional offline engines
        </p>
        <p>
          {piperInstalled
            ? 'The offline Tamil voice (Piper “ta_IN google”, 77 MB) is installed and runs entirely in this browser. '
            : 'A natural offline Tamil voice (Piper “ta_IN google”, about 80 MB) can be installed into public/voices/piper/ — see README. '}
          Whisper speech recognition (75 MB–1.5 GB) could also run in the browser but is not installed. Nothing is downloaded automatically.
        </p>
      </div>
    </div>
  )
}

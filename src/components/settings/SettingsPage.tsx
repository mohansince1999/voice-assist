import { ArrowLeft, Check, LoaderCircle, Monitor, Moon, Plug, RefreshCw, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DEFAULT_OLLAMA_URL, normalizeBaseUrl, OllamaClient } from '../../lib/ollama/client'
import { describeOllamaError, isOriginAllowedByDefault } from '../../lib/ollama/errors'
import { CONTEXT_LENGTHS, type ThemePreference } from '../../lib/storage/prefs'
import { cn, formatBytes } from '../../lib/utils/format'
import { useOllamaStore } from '../../store/ollamaStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useUiStore } from '../../store/uiStore'
import { CapabilityBadges } from '../ui/CapabilityBadges'
import { VoiceSettingsSection } from './VoiceSettingsSection'
import { StatusDot } from '../ui/StatusDot'
import { STATUS_LABEL } from '../ui/statusLabels'

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

const THEMES: Array<{ value: ThemePreference; label: string; Icon: typeof Sun }> = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
]

const KEEP_ALIVE = [
  { value: '0', label: 'Unload immediately' },
  { value: '5m', label: '5 minutes' },
  { value: '10m', label: '10 minutes' },
  { value: '30m', label: '30 minutes' },
  { value: '-1', label: 'Keep loaded' },
]

type TestState = { state: 'idle' } | { state: 'testing' } | { state: 'ok'; version: string; count: number } | { state: 'fail'; title: string; detail: string }

export function SettingsPage() {
  const { settings, update } = useSettingsStore()
  const { status, version, models, refresh } = useOllamaStore()
  const { sidebarOpen, setView } = useUiStore()
  const [url, setUrl] = useState(settings.ollamaUrl)
  const [test, setTest] = useState<TestState>({ state: 'idle' })
  const origin = window.location.origin

  const testAndSave = async () => {
    const normalized = normalizeBaseUrl(url)
    try {
      new URL(normalized)
    } catch {
      setTest({ state: 'fail', title: 'Invalid URL', detail: 'Enter a URL like http://localhost:11434' })
      return
    }
    setTest({ state: 'testing' })
    const client = new OllamaClient(normalized)
    try {
      const v = await client.version()
      const tags = await client.tags()
      setTest({ state: 'ok', version: v, count: tags.length })
      setUrl(normalized)
      update({ ollamaUrl: normalized })
    } catch (err) {
      setTest({ state: 'fail', ...describeOllamaError(err, normalized) })
    }
  }

  return (
    <main className="h-full min-w-0 flex-1 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-6 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setView('chat')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-fg"
          >
            <ArrowLeft size={16} aria-hidden="true" /> {sidebarOpen ? 'Back to chat' : 'Back'}
          </button>
          <h1 className="ml-2 text-xl font-semibold tracking-tight">Settings</h1>
        </div>

        <div className="space-y-4">
          <Section title="Ollama connection" description="The app talks directly from your browser to the Ollama HTTP API.">
            <div className="mb-3 flex items-center gap-2 text-sm">
              <StatusDot status={status} />
              <span>{STATUS_LABEL[status]}</span>
              {version && <span className="text-muted">· v{version}</span>}
              <button
                type="button"
                onClick={() => void refresh(settings.ollamaUrl)}
                className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-fg"
              >
                <RefreshCw size={12} aria-hidden="true" /> Re-check
              </button>
            </div>
            <label htmlFor="ollama-url" className="text-sm font-medium">
              Server URL
            </label>
            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
              <input
                id="ollama-url"
                type="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value)
                  setTest({ state: 'idle' })
                }}
                onKeyDown={(e) => e.key === 'Enter' && void testAndSave()}
                placeholder={DEFAULT_OLLAMA_URL}
                spellCheck={false}
                className="min-w-0 flex-1 rounded-xl border border-border bg-bg px-3 py-2 font-mono text-sm outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => void testAndSave()}
                disabled={test.state === 'testing'}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-60"
              >
                {test.state === 'testing' ? <LoaderCircle size={16} className="animate-spin" /> : <Plug size={16} />}
                Test &amp; save
              </button>
              {url !== DEFAULT_OLLAMA_URL && (
                <button
                  type="button"
                  onClick={() => {
                    setUrl(DEFAULT_OLLAMA_URL)
                    setTest({ state: 'idle' })
                  }}
                  className="rounded-xl border border-border px-3 py-2 text-sm hover:bg-surface-2"
                >
                  Reset
                </button>
              )}
            </div>
            {test.state === 'ok' && (
              <p className="mt-2 flex items-center gap-1.5 text-sm text-success">
                <Check size={14} /> Connected to Ollama v{test.version} · {test.count} model{test.count === 1 ? '' : 's'} installed. Saved.
              </p>
            )}
            {test.state === 'fail' && (
              <div role="alert" className="mt-2 text-sm">
                <p className="font-medium text-danger">{test.title}</p>
                <p className="break-words text-muted">{test.detail}</p>
              </div>
            )}

            <details className="mt-4 rounded-xl bg-surface-2 px-4 py-3 text-sm">
              <summary className="cursor-pointer font-medium">CORS &amp; remote access</summary>
              <div className="mt-2 space-y-2 text-muted">
                <p>
                  Ollama accepts browser requests from <code>localhost</code> / <code>127.0.0.1</code> by default.{' '}
                  {isOriginAllowedByDefault(origin) ? (
                    <>
                      This page (<code>{origin}</code>) is allowed — no configuration needed.
                    </>
                  ) : (
                    <>
                      This page is served from <code>{origin}</code>, which is <strong className="text-warning">not</strong> allowed by default.
                    </>
                  )}
                </p>
                <p>To open the app from another origin (e.g. another device on your LAN), allow it in Ollama:</p>
                <pre className="overflow-x-auto rounded-lg bg-bg p-3 font-mono text-xs text-fg">{`sudo systemctl edit ollama
# add:
[Service]
Environment="OLLAMA_ORIGINS=${origin}"
# then:
sudo systemctl restart ollama`}</pre>
              </div>
            </details>
          </Section>

          <Section title="Appearance">
            <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
              {THEMES.map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={settings.theme === value}
                  onClick={() => update({ theme: value })}
                  className={cn(
                    'flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-sm transition-colors',
                    settings.theme === value ? 'border-accent bg-accent/10 font-medium' : 'border-border hover:bg-surface-2',
                  )}
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </Section>

          <Section
            title="Model routing"
            description="Auto mode sends translation, code and image requests to suitable installed models. You always see when it does, and can override per message."
          >
            <div role="radiogroup" aria-label="Routing mode" className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  { value: 'auto', label: 'Auto', hint: 'Translation → TranslateGemma, others → your model' },
                  { value: 'manual', label: 'Manual', hint: 'Always use the model in the selector' },
                ] as const
              ).map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={settings.routingMode === o.value}
                  onClick={() => update({ routingMode: o.value })}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-left text-sm transition-colors',
                    settings.routingMode === o.value ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-2',
                  )}
                >
                  <span className="block font-medium">{o.label}</span>
                  <span className="block text-xs text-muted">{o.hint}</span>
                </button>
              ))}
            </div>
          </Section>

          <Section title="Generation">
            <label className="flex items-start justify-between gap-4">
              <span>
                <span className="block text-sm font-medium">Thinking mode</span>
                <span className="block text-sm text-muted">Let models that support it reason before answering. Slower, sometimes better.</span>
              </span>
              <input
                type="checkbox"
                checked={settings.thinking}
                onChange={(e) => update({ thinking: e.target.checked })}
                className="mt-1 h-5 w-5 accent-[var(--accent)]"
              />
            </label>
            <label className="mt-4 flex items-start justify-between gap-4">
              <span>
                <span className="block text-sm font-medium">Smart conversation titles</span>
                <span className="block text-sm text-muted">After the first reply, ask the same model for a short title.</span>
              </span>
              <input
                type="checkbox"
                checked={settings.autoTitle}
                onChange={(e) => update({ autoTitle: e.target.checked })}
                className="mt-1 h-5 w-5 accent-[var(--accent)]"
              />
            </label>
            <label className="mt-4 flex items-center justify-between gap-4">
              <span>
                <span className="block text-sm font-medium">Keep model loaded</span>
                <span className="block text-sm text-muted">Switching models reloads them into memory, which can take 10–20 s.</span>
              </span>
              <select
                value={settings.keepAlive}
                onChange={(e) => update({ keepAlive: e.target.value })}
                className="rounded-lg border border-border bg-bg px-2 py-1.5 text-sm"
              >
                {KEEP_ALIVE.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-4 flex items-center justify-between gap-4">
              <span>
                <span className="block text-sm font-medium">Context length</span>
                <span className="block text-sm text-muted">
                  How much of the conversation the model can see. Longer chats beyond this drop their oldest messages (each reply says so). Changing it
                  reloads the model once; larger windows use more memory.
                </span>
              </span>
              <select
                value={settings.contextLength}
                onChange={(e) => update({ contextLength: Number(e.target.value) })}
                className="rounded-lg border border-border bg-bg px-2 py-1.5 text-sm"
              >
                {CONTEXT_LENGTHS.map((n) => (
                  <option key={n} value={n}>
                    {n / 1024}K tokens
                  </option>
                ))}
              </select>
            </label>
          </Section>

          <Section title="Voice" description="Speech input and read-aloud. Every engine shows where your audio or text is processed.">
            <VoiceSettingsSection />
          </Section>

          <Section title="Installed models" description="Detected from your Ollama server. This app never downloads models.">
            {models.length === 0 ? (
              <p className="text-sm text-muted">{status === 'online' ? 'No models installed.' : 'Connect to Ollama to see models.'}</p>
            ) : (
              <ul className="divide-y divide-border">
                {models.map((m) => (
                  <li key={m.name} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      <span className="block font-mono text-sm">{m.name}</span>
                      <span className="block text-xs text-muted">
                        {[m.family, m.parameterSize, m.quantization, formatBytes(m.sizeBytes)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <CapabilityBadges capabilities={m.capabilities} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </main>
  )
}

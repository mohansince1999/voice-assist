# My Local AI

A private, offline-first AI chat app. React + TypeScript + Vite in the browser, talking directly to a local
[Ollama](https://ollama.com) server — no backend, no cloud APIs.

## Requirements

- Ollama running at `http://localhost:11434` (configurable in Settings)
- At least one chat model installed, e.g. `gemma4:e4b`
- Node.js + npm (build tooling only)

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server at http://localhost:5173 |
| `npm test` | Vitest unit, component and app integration tests |
| `npm run test:coverage` | Tests with a V8 coverage summary |
| `npm run typecheck` | TypeScript project check |
| `npm run lint` | oxlint |
| `npm run build` | Typecheck + production build to `dist/` |
| `npm run preview` | Serve the production build at http://localhost:4173 |

## Running the production build

`npm run build` writes a static site to `dist/` with relative paths, so any static web server works — no Node at
runtime:

- **Apache (already on this machine):** http://localhost/demo/ollama/dist/
- `npm run preview` → http://localhost:4173
- or e.g. `python3 -m http.server -d dist 8080`

Opening `dist/index.html` directly from disk (`file://`) does not work: browsers block module scripts there.

Chats and settings live in the browser's IndexedDB / LocalStorage, which are **per address** — the dev server
(`localhost:5173`), the preview (`localhost:4173`) and Apache (`localhost`) each keep their own history.

## CORS

Ollama accepts browser requests from `localhost` / `127.0.0.1` origins by default, so the dev and preview servers
work without configuration. To open the app from another origin (e.g. a LAN IP), allow it in Ollama:

```bash
sudo systemctl edit ollama
# [Service]
# Environment="OLLAMA_ORIGINS=http://192.168.1.10:5173"
sudo systemctl restart ollama
```

## Model router

In **Auto** mode (Settings → Model routing) each message is classified before sending:

| Intent | Goes to |
| --- | --- |
| Explicit translation (`Translate to Tamil: …`, `ஆங்கிலத்தில் மொழிபெயர்: …`) | TranslateGemma, using its single-turn prompt format |
| Code | a dedicated code model if installed, otherwise your selected model |
| Images | your model if it reports `vision`, else another vision model — never a text-only model |
| Image + `Translate to <language>` | two steps: a vision model (gemma4) extracts the text, then TranslateGemma translates it |
| Everything else | your selected model |

Whenever a message goes to a different model, a chip above the composer says so and offers "Use <model> instead";
the reply records which model answered and why. **Manual** mode always uses the selected model.

## Project layout

```
src/
  app/          App shell
  components/   sidebar, chat, composer, settings, voice, ui, brand
  hooks/        theme, Ollama status polling, online/media-query helpers
  lib/
    ollama/     HTTP client, types, error mapping (incl. CORS hints)
    chat/       message types, history builder, title helpers
    router/     intent detection, model router, TranslateGemma prompt, language table
    storage/    IndexedDB (conversations, messages, attachments) + LocalStorage settings
    images/     validation (magic bytes) and downscaling
    voice/      audio capture + WAV, end-of-speech detection, speech-to-text engines, read-aloud (incl. streaming)
    utils/      ids, formatting, keyboard helpers
  store/        zustand stores (settings, ollama, chat, ui, voice, voice conversation)
tests/          Vitest + Testing Library
```

## Status

- **Phase 1 (done):** app shell, themes, sidebar, model selector, settings, chat with context.
- **Phase 2 (done):** streaming + stop, IndexedDB history (search, pin, rename, date groups), markdown + code
  highlighting, copy / regenerate / edit-and-resend, AI titles, client-side model router.
- **Phase 3 (done):** JPG/PNG/WEBP attachments (picker, drag & drop, paste; magic-byte + size validation, max 4 ×
  20 MB, downscaled to 2048 px), images stored in IndexedDB and kept in vision-model context, quick actions
  (describe / extract text / translate), two-step image translation with the extracted text shown.
- **Phase 4 (done):** dictation (mic button, level meter, timer, English / Tamil / Tanglish), read-aloud
  per reply (play / pause / resume / stop, sentence-chunked), Voice settings with a live capability probe.
- **Phase 5 (done):** voice chat screen (composer button) sharing the active chat's history — hands-free turns
  that end on a pause, push-to-talk (hold the orb or Space), replies spoken sentence-by-sentence while they stream,
  interrupt with a tap / Space (or by speaking, opt-in, headphones), listening / thinking / speaking animations,
  live captions, automatic re-listening.
- **Phase 6 (done):** context-length setting with history trimming, bundle splitting and render memoisation,
  production Content-Security-Policy, app-level integration tests and coverage, offline verification.

## Offline & privacy (verified)

The production build was run from Apache in headless Chrome with **all internet DNS disabled**
(`--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost"`, confirmed by a failing request to example.com):

| Check | Result |
| --- | --- |
| Hosts contacted | only `http://localhost` (the app) and `http://localhost:11434` (Ollama) |
| Load | DOMContentLoaded 17 ms, ~370 KB transferred, all local |
| Chat, history trimming, voice screen, reload persistence | all worked |
| Content-Security-Policy violations | none |

- No CDN, web fonts or remote images: system fonts only; markdown images from the web are not loaded.
- The build ships a CSP (`vite.config.ts`): scripts, styles, fonts and images only from the app itself; the inline
  theme script is allowed by hash. `connect-src` allows http(s) because the Ollama URL is configurable.
- The only optional network use is opt-in: cloud speech recognition and online voices (Settings → Voice).
- The Piper Tamil voice is served by the app itself from `voices/piper/` (CSP `'wasm-unsafe-eval'` allows
  compiling its WebAssembly). The build is ~107 MB because of it; the app's own code is unchanged in size.

## Performance

- **Context length** (Settings → Generation, default 8K): sent as `num_ctx` on *every* request — chat, titles,
  transcription and OCR — because Ollama reloads the model whenever `num_ctx` changes (~10–12 s here). Measured on
  the RTX 3050 Ti: 4K, 8K and 16K all generate at ~14 tok/s with negligible extra VRAM.
- Long chats drop their oldest turns to fit (estimated at 3 chars/token; measured gemma4 ratios: English 4.9,
  Tamil 4.5, Tanglish 3.2, code 2.3) and the reply says how many were left out, instead of Ollama silently
  truncating the start of the prompt.
- Streaming into a 40-message, code-heavy conversation produced **no main-thread task over 50 ms** — message
  bubbles are memoised so only the streaming reply re-renders.
- Bundle (gzip): app 108 KB, markdown + highlighting 103 KB (loaded with the first message), settings 7.5 KB and
  voice chat 3.7 KB (on demand), CSS 8 KB.

## Testing

195 tests (Vitest + Testing Library + fake-indexeddb), ~78% line coverage. They cover the Ollama client and NDJSON
streaming, the model router, IndexedDB storage, image validation, the voice engines (including Piper phoneme
mapping, the Piper engine against a fake worker and Tamil routing), VAD, streaming speech and the
voice conversation state machine, plus whole-app flows: chat → reload → restore, regenerate / edit, context
trimming, offline Ollama, sidebar search / pin / rename / delete, and settings. Microphone, real voices and real
Tamil speech can only be checked by hand in a normal browser.

## Voice

Every engine shows where audio or text is processed (**Local** / **On-device** / **Cloud**).

| Engine | Where | Default |
| --- | --- | --- |
| Speech-to-text via an Ollama model with the `audio` capability (gemma4) | local — recorded audio is sent only to your Ollama server as 16 kHz WAV | **on** |
| Browser Web Speech, on-device | the browser's on-device pack (where supported) | off |
| Browser Web Speech, cloud | the browser vendor's servers | off, needs explicit consent in Settings |
| Read-aloud (`speechSynthesis`) | local voices only; online voices need opt-in | on |
| Offline Tamil voice (Piper, bundled) | in this browser — a web worker runs the model with WebAssembly | on for Tamil sentences |

### Voice chat

| | Hands-free (default) | Push to talk |
| --- | --- | --- |
| Your turn ends | after a pause (0.8 / 1.2 / 2 s, Settings → Voice) | when you release the orb or Space |
| After the reply | listens again automatically | waits for you |
| Nothing heard | not sent to the model; pauses after two empty turns | "No speech was detected" |

- Voice turns go into the same conversation as typed ones (marked "Spoken"), so context is shared both ways.
- Voice turns ask the model for short spoken-style answers and skip thinking mode to keep latency low.
- Interrupt any reply with a tap, Space, or the Stop button. "Interrupt by speaking" is off by default: it keeps the
  microphone open during replies, and browser speech is not echo-cancelled, so through speakers the AI can
  interrupt itself — use headphones.
- If the speech-recognition model and the chat model differ, the screen warns that each turn may reload a model
  (only one fits in 4 GB of VRAM).

Findings on this machine (Chrome 159 headless, Ollama 0.40):

- English transcription with gemma4:e4b works well (~1 s for a short sentence) but is not robust to unclear
  audio: with synthetic test speech, small changes in leading silence flipped one clip between a correct
  transcript and an invented sentence. Captions show exactly what was heard. Tamil and Tanglish have not been
  verified with a real human voice — synthetic test audio was too poor to judge.
- Chrome exposed **no local voices and no Tamil voice**; all 19 voices were online. Read-aloud therefore says so
  instead of speaking, unless online voices are allowed. Settings → Voice shows what *your* browser actually has.
- Chrome on-device recognition: en-US / en-IN downloadable, ta-IN unavailable.
- Whisper speech-to-text (75 MB–1.5 GB) is **not installed**; it would be a separate download needing approval.
  English read-aloud still depends on the browser's voices — an offline English Piper voice would also need approval.

### Offline Tamil voice (Piper)

Tamil sentences are read by the Piper voice `ta_IN-google-medium`, which runs entirely in the browser: a module
worker (`src/lib/voice/tts/piper/`) phonemizes the text with espeak-ng compiled to WebAssembly, maps the phonemes
to ids the way Piper 1.5 does (vowel clusters, `^ _ … $` framing), and runs the VITS model with
`onnxruntime-web` (wasm, single-threaded unless the page is cross-origin isolated). English sentences in the same
reply keep using the browser voice. Settings → Voice → Tamil voice: *Automatic* uses Piper when it is installed;
you can also pick a browser voice, and choose one of the 40 Piper speakers. The model loads on first use
(a few seconds); later sentences are synthesised while the previous one plays.

Files in `public/voices/piper/` (copied into `dist/` by the build, ~92 MB):

| File | Source | Licence |
| --- | --- | --- |
| `ta_IN-google-medium.onnx` (76.8 MB, sha256 `1a2c7e0e…c760f523`), `.onnx.json`, `MODEL_CARD.md` | [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices/tree/main/ta/ta_IN/google/medium) | voice trained on OpenSLR 65 — CC BY-SA 4.0 |
| `piper_phonemize.wasm`, `.data` (espeak-ng data, incl. Tamil dictionary), `.mjs` | npm `@diffusionstudio/piper-wasm` 1.0.0 (the `.mjs` is its `piper_phonemize.js` plus a final `export default createPiperPhonemize;`) | wrapper MIT; espeak-ng GPL-3.0 |

`onnxruntime-web` (MIT) is a normal npm dependency; Vite bundles its 14.8 MB wasm next to the worker. To remove
the voice, delete `public/voices/piper/` — the app detects that and falls back to browser voices.
Because the voice data is CC BY-SA and espeak-ng is GPL-3.0, keep those notices if you redistribute the build.

### Known model limits (verified on this machine)

- TranslateGemma cannot read Tamil script from images (it invents text), so image translation always extracts
  the text with gemma4 first.
- gemma4:e4b reads Tamil text in images *mostly* correctly but can misread vowel signs, which can change the
  meaning. The extracted text is always shown so it can be checked and corrected.
# voice-assist

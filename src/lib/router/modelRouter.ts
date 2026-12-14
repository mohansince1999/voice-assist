import type { ModelInfo } from '../ollama/types'
import {
  detectIntent,
  INTENT_LABEL,
  parseImageTranslationRequest,
  parseTranslationRequest,
  type ImageTranslationRequest,
  type Intent,
  type TranslationRequest,
} from './intents'

export type RoutingMode = 'auto' | 'manual'

export interface RouteInput {
  text: string
  hasImages?: boolean
  /** Earlier messages in this conversation carry images. */
  historyHasImages?: boolean
  models: ModelInfo[]
  /** Model chosen in the selector (may be null or no longer installed). */
  selectedModel: string | null
  mode: RoutingMode
  /** User clicked "use my selected model instead" for this message. */
  forceSelected?: boolean
}

export interface Route {
  intent: Intent
  model: ModelInfo | null
  /** Shown to the user whenever the router picks something other than their selected model. */
  reason: string
  /** True when `model` differs from the user's selected/default model. */
  rerouted: boolean
  /** Set when the request must not be sent (e.g. image to a text-only model). */
  blocked?: string
  /** Present when the request will be sent with the TranslateGemma prompt format. */
  translation?: TranslationRequest
  /**
   * Two-step image translation: `extractModel` reads the text from the image,
   * then `model` translates it. (TranslateGemma cannot reliably read non-Latin
   * scripts such as Tamil from images, so it only ever sees extracted text.)
   */
  imageTranslation?: ImageTranslationRequest & { extractModel: ModelInfo }
}

const TRANSLATION_MODEL = /translategemma|(^|[-_/:])translat/i
const CODE_MODEL = /coder|codellama|starcoder|codegemma|codestral|devstral/i

const canChat = (m: ModelInfo) => m.capabilities.includes('completion')
const hasVision = (m: ModelInfo) => m.capabilities.includes('vision')
export const isTranslationModel = (m: ModelInfo) => TRANSLATION_MODEL.test(m.name)

/** The user's model: the saved choice if installed, else a general-purpose default. */
export function resolveActiveModel(models: ModelInfo[], selected: string | null): ModelInfo | null {
  if (selected) {
    const m = models.find((x) => x.name === selected)
    if (m) return m
  }
  const chatCapable = models.filter(canChat)
  // Specialist models (e.g. TranslateGemma) are poor general chat defaults.
  return chatCapable.find((m) => !isTranslationModel(m) && !CODE_MODEL.test(m.name)) ?? chatCapable[0] ?? null
}

/** Best general-purpose vision model: the selected one if suitable, else any non-translation vision model. */
export function pickVisionModel(models: ModelInfo[], selected: ModelInfo | null): ModelInfo | null {
  if (selected && canChat(selected) && hasVision(selected) && !isTranslationModel(selected)) return selected
  const vision = models.filter((m) => canChat(m) && hasVision(m))
  return vision.find((m) => !isTranslationModel(m)) ?? vision[0] ?? null
}

export function routeRequest(input: RouteInput): Route {
  const route = routeRequestInner(input)
  // Earlier images can only be seen by vision models — say so instead of silently dropping them.
  if (input.historyHasImages && !input.hasImages && route.model && !hasVision(route.model) && !route.blocked) {
    return { ...route, reason: `${route.reason} Earlier images in this chat are not visible to ${route.model.name}.` }
  }
  return route
}

function routeRequestInner(input: RouteInput): Route {
  const { text, hasImages = false, models, mode } = input
  const intent = detectIntent(text, { hasImages })
  const selected = resolveActiveModel(models, input.selectedModel)
  const parsedTranslation = parseTranslationRequest(text)
  const withTranslation = (model: ModelInfo | null) =>
    model && !hasImages && isTranslationModel(model) && parsedTranslation ? parsedTranslation : undefined

  if (!selected) {
    return { intent, model: null, reason: 'No chat-capable model is installed.', rerouted: false, blocked: 'Install a chat model with `ollama pull`.' }
  }

  // Manual mode / explicit override: always the user's model, but still never send images to a text-only model.
  if (mode === 'manual' || input.forceSelected) {
    if (hasImages && !hasVision(selected)) {
      return {
        intent,
        model: selected,
        reason: `${selected.name} cannot read images.`,
        rerouted: false,
        blocked: `${selected.name} is text-only. Choose a vision-capable model or remove the image.`,
      }
    }
    return { intent, model: selected, reason: `Using your selected model ${selected.name}.`, rerouted: false, translation: withTranslation(selected) }
  }

  const pick = (model: ModelInfo, reason: string): Route => ({
    intent,
    model,
    reason,
    rerouted: model.name !== selected.name,
    translation: withTranslation(model),
  })

  switch (intent) {
    case 'vision': {
      const best = pickVisionModel(models, selected)
      if (!best) {
        return {
          intent,
          model: null,
          reason: 'No installed model reports vision capability.',
          rerouted: false,
          blocked: 'None of your installed models can read images.',
        }
      }
      if (best.name === selected.name) return pick(best, `${best.name} supports images.`)
      return pick(
        best,
        isTranslationModel(selected)
          ? `${selected.name} only translates — image questions go to ${best.name}.`
          : `${selected.name} is text-only, so ${INTENT_LABEL.vision.toLowerCase()} goes to ${best.name}.`,
      )
    }
    case 'translate': {
      if (hasImages) {
        const req = parseImageTranslationRequest(text)!
        const extractModel = pickVisionModel(models, selected)
        if (!extractModel) {
          return { intent, model: null, reason: 'No vision model to read the image.', rerouted: false, blocked: 'None of your installed models can read images.' }
        }
        const translator = models.find((m) => canChat(m) && isTranslationModel(m)) ?? extractModel
        return {
          intent,
          model: translator,
          rerouted: translator.name !== selected.name || extractModel.name !== selected.name,
          reason:
            translator.name === extractModel.name
              ? `${extractModel.name} reads the text, then translates it to ${req.target.name}.`
              : `${extractModel.name} reads the text, then ${translator.name} translates it to ${req.target.name}.`,
          imageTranslation: { ...req, extractModel },
        }
      }
      if (isTranslationModel(selected)) return pick(selected, 'Translation model selected.')
      const translator = models.find((m) => canChat(m) && isTranslationModel(m))
      if (!translator) return pick(selected, `No translation model installed — ${selected.name} will translate.`)
      const t = parsedTranslation!
      return pick(translator, `${t.source.name} → ${t.target.name} goes to ${translator.name}.`)
    }
    case 'code': {
      if (CODE_MODEL.test(selected.name)) return pick(selected, 'Code model selected.')
      const coder = models.find((m) => canChat(m) && CODE_MODEL.test(m.name))
      if (coder) return pick(coder, `Code assistance goes to ${coder.name}.`)
      // A translation model is not a code assistant; fall back to a general model.
      if (isTranslationModel(selected)) {
        const general = resolveActiveModel(models, null)
        if (general && !isTranslationModel(general)) return pick(general, `${selected.name} is a translation model — code help goes to ${general.name}.`)
      }
      return pick(selected, `${selected.name} handles code (no dedicated code model installed).`)
    }
    case 'chat':
    default: {
      // Plain chat with a translation model selected: TranslateGemma isn't a chat model.
      if (isTranslationModel(selected)) {
        const general = resolveActiveModel(models, null)
        if (general && !isTranslationModel(general)) return pick(general, `${selected.name} only translates — general chat goes to ${general.name}.`)
      }
      return pick(selected, `Using ${selected.name}.`)
    }
  }
}

import type { TranslationRequest } from './intents'

/**
 * Prompt format TranslateGemma was trained on. It is a translation model, not
 * a chat model, so it receives only this single user turn (no history).
 */
export function buildTranslatePrompt({ text, source, target }: TranslationRequest): string {
  const s = `${source.name} (${source.code})`
  const t = `${target.name} (${target.code})`
  return (
    `You are a professional ${s} to ${t} translator. Your goal is to accurately convey the meaning and nuances of the ` +
    `original ${source.name} text while adhering to ${target.name} grammar, vocabulary, and cultural sensitivities.\n` +
    `Produce only the ${target.name} translation, without any additional explanations or commentary. ` +
    `Please translate the following ${source.name} text into ${target.name}:\n\n\n${text}`
  )
}

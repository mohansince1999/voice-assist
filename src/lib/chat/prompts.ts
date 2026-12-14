/** Step 1 of image translation, and the "Extract text" quick action. */
export const OCR_PROMPT =
  'Extract all text from this image exactly as written, preserving line breaks and the original language and script. ' +
  'Output only the extracted text. If the image contains no readable text, output exactly: NO_TEXT'

export const NO_TEXT_MARKER = 'NO_TEXT'

export function isNoText(extracted: string): boolean {
  const t = extracted.trim()
  return !t || t.replace(/[`*".]/g, '').trim().toUpperCase() === NO_TEXT_MARKER
}

/** True when Enter should submit: plain Enter, not Shift+Enter, not while an IME (e.g. Tamil) is composing. */
export function isSubmitKey(e: { key: string; shiftKey: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing
}

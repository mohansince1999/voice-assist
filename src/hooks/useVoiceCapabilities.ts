import { useCallback, useEffect, useState } from 'react'
import { getRecognitionCtor, onDeviceAvailability, type OnDeviceAvailability } from '../lib/voice/stt/webSpeech'
import type { SpeechLanguage } from '../lib/voice/types'

export type MicPermission = 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown'

export interface VoiceCapabilities {
  secure: boolean
  canRecord: boolean
  mic: MicPermission
  recognition: boolean
  onDevice: Record<SpeechLanguage, OnDeviceAvailability>
}

/** Runtime check of what this browser really supports — nothing is assumed. */
export function useVoiceCapabilities(): { caps: VoiceCapabilities | null; refresh: () => void } {
  const [caps, setCaps] = useState<VoiceCapabilities | null>(null)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const canRecord = !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
      let mic: MicPermission = canRecord ? 'unknown' : 'unsupported'
      try {
        if (canRecord && navigator.permissions) mic = (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state as MicPermission
      } catch {
        /* Firefox may not support querying microphone permission */
      }
      const [en, ta, tanglish] = await Promise.all((['en', 'ta', 'tanglish'] as const).map(onDeviceAvailability))
      if (!cancelled) setCaps({ secure: globalThis.isSecureContext === true, canRecord, mic, recognition: !!getRecognitionCtor(), onDevice: { en, ta, tanglish } })
    })()
    return () => {
      cancelled = true
    }
  }, [nonce])

  return { caps, refresh: useCallback(() => setNonce((n) => n + 1), []) }
}

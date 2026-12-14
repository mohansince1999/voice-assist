import { ChatView } from '../components/chat/ChatView'
import { Sidebar } from '../components/sidebar/Sidebar'
import { useOllamaStatus } from '../hooks/useOllamaStatus'
import { useTheme } from '../hooks/useTheme'
import { lazy, Suspense, useEffect } from 'react'
import { useChatStore } from '../store/chatStore'
import { useConversationStore } from '../store/conversationStore'
import { useUiStore } from '../store/uiStore'

// Opened on demand; kept out of the initial bundle.
const SettingsPage = lazy(() => import('../components/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const VoiceConversation = lazy(() => import('../components/voice/VoiceConversation').then((m) => ({ default: m.VoiceConversation })))

export function App() {
  useTheme()
  useOllamaStatus()
  const view = useUiStore((s) => s.view)
  const hydrate = useChatStore((s) => s.hydrate)
  const voiceOpen = useConversationStore((s) => s.open)
  useEffect(() => {
    void hydrate()
  }, [hydrate])

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar />
      {view === 'settings' ? (
        <Suspense fallback={<div className="flex-1 bg-bg" />}>
          <SettingsPage />
        </Suspense>
      ) : (
        <ChatView />
      )}
      {voiceOpen && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-bg" />}>
          <VoiceConversation />
        </Suspense>
      )}
    </div>
  )
}

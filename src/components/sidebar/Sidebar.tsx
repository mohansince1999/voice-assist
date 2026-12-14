import { MessageSquarePlus, PanelLeft, Search, Settings, Trash2, WifiOff, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { useOnline } from '../../hooks/useOnline'
import { searchConversations } from '../../lib/storage/conversations'
import { cn, groupByDate } from '../../lib/utils/format'
import { useChatStore } from '../../store/chatStore'
import { useOllamaStore } from '../../store/ollamaStore'
import { useUiStore } from '../../store/uiStore'
import { Wordmark } from '../brand/Logo'
import { IconButton } from '../ui/IconButton'
import { StatusDot } from '../ui/StatusDot'
import { STATUS_LABEL } from '../ui/statusLabels'
import { ConversationItem } from './ConversationItem'
import { ModelSelector } from './ModelSelector'

export function Sidebar() {
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const { sidebarOpen, setSidebarOpen, setView, view } = useUiStore()
  const { conversations, activeId, busyId, newChat, selectChat, deleteChat, clearAll, renameChat, togglePin } = useChatStore()
  const status = useOllamaStore((s) => s.status)
  const online = useOnline()
  const [query, setQuery] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)

  // Full-text search across titles and message content in IndexedDB (debounced).
  const [hits, setHits] = useState<Set<string> | null>(null)
  useEffect(() => {
    const q = query.trim()
    if (!q) return
    let cancelled = false
    const t = setTimeout(() => {
      searchConversations(q)
        .then((ids) => !cancelled && setHits(ids))
        .catch(() => {
          // Storage unavailable: fall back to titles in memory.
          if (!cancelled) setHits(new Set(conversations.filter((c) => c.title.toLowerCase().includes(q.toLowerCase())).map((c) => c.id)))
        })
    }, 180)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [query, conversations])

  const activeHits = query.trim() ? hits : null
  const filtered = useMemo(
    () => (activeHits ? conversations.filter((c) => activeHits.has(c.id)) : conversations),
    [conversations, activeHits],
  )
  const pinned = filtered.filter((c) => c.pinned)
  const groups = groupByDate(
    filtered.filter((c) => !c.pinned),
    (c) => c.updatedAt,
  )

  const closeOnMobile = () => !isDesktop && setSidebarOpen(false)

  return (
    <>
      {/* Mobile backdrop */}
      {!isDesktop && sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-black/40" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      )}
      <aside
        aria-label="Sidebar"
        className={cn(
          'z-40 flex h-full w-[272px] shrink-0 flex-col border-r border-border bg-sidebar transition-[margin,transform] duration-200',
          isDesktop ? (sidebarOpen ? 'ml-0' : '-ml-[272px]') : cn('fixed inset-y-0 left-0', sidebarOpen ? 'translate-x-0' : '-translate-x-full'),
        )}
      >
        <div className="flex items-center justify-between px-3 pt-3 pb-2">
          <Wordmark />
          <IconButton label="Close sidebar" onClick={() => setSidebarOpen(false)}>
            {isDesktop ? <PanelLeft size={18} /> : <X size={18} />}
          </IconButton>
        </div>

        <div className="space-y-2 px-3">
          <button
            type="button"
            onClick={() => {
              newChat()
              setView('chat')
              closeOnMobile()
            }}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors hover:bg-surface-2"
          >
            <MessageSquarePlus size={18} aria-hidden="true" /> New chat
          </button>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-1.5 text-sm focus-within:border-accent">
            <Search size={16} className="text-muted" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              className="w-full bg-transparent outline-none placeholder:text-muted"
            />
          </label>
        </div>

        <nav aria-label="Conversations" className="mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {filtered.length === 0 && (
            <p className="px-2 py-3 text-sm text-muted">{query ? 'No matching chats.' : 'No conversations yet.'}</p>
          )}
          {[...(pinned.length ? [{ label: 'Pinned', items: pinned }] : []), ...groups].map((g) => (
            <section key={g.label} className="mb-3">
              <h2 className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{g.label}</h2>
              <ul className="space-y-0.5">
                {g.items.map((c) => (
                  <ConversationItem
                    key={c.id}
                    conversation={c}
                    active={c.id === activeId && view === 'chat'}
                    generating={busyId === c.id}
                    onSelect={() => {
                      void selectChat(c.id)
                      setView('chat')
                      closeOnMobile()
                    }}
                    onRename={(t) => renameChat(c.id, t)}
                    onTogglePin={() => togglePin(c.id)}
                    onDelete={() => void deleteChat(c.id)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </nav>

        <div className="space-y-2 border-t border-border p-3">
          <ModelSelector />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setView('settings')
                closeOnMobile()
              }}
              className={cn(
                'flex flex-1 items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-surface-2',
                view === 'settings' && 'bg-surface-2 font-medium',
              )}
            >
              <Settings size={16} aria-hidden="true" /> Settings
              <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted">
                {!online && <WifiOff size={12} aria-label="Browser offline" />}
                <StatusDot status={status} />
                <span className="sr-only">{STATUS_LABEL[status]}</span>
              </span>
            </button>
            {confirmClear ? (
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    void clearAll()
                    setConfirmClear(false)
                  }}
                  className="rounded-md bg-danger px-2 py-1 text-xs font-medium text-white"
                >
                  Clear all
                </button>
                <IconButton label="Cancel" onClick={() => setConfirmClear(false)} className="h-7 w-7">
                  <X size={14} />
                </IconButton>
              </span>
            ) : (
              <IconButton label="Clear history" onClick={() => setConfirmClear(true)} disabled={conversations.length === 0}>
                <Trash2 size={16} />
              </IconButton>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}

import { Ellipsis, Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../lib/chat/types'
import { cn } from '../../lib/utils/format'

interface Props {
  conversation: Conversation
  active: boolean
  generating: boolean
  onSelect: () => void
  onRename: (title: string) => void
  onTogglePin: () => void
  onDelete: () => void
}

export function ConversationItem({ conversation: c, active, generating, onSelect, onRename, onTogglePin, onDelete }: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [draft, setDraft] = useState(c.title)
  const rootRef = useRef<HTMLLIElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setMenuOpen(false)
        setConfirmDelete(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        setConfirmDelete(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  useEffect(() => {
    if (renaming) inputRef.current?.select()
  }, [renaming])

  const commitRename = () => {
    setRenaming(false)
    if (draft.trim() && draft.trim() !== c.title) onRename(draft)
    else setDraft(c.title)
  }

  if (renaming) {
    return (
      <li className="px-1 py-0.5">
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRename()
            if (e.key === 'Escape') {
              setDraft(c.title)
              setRenaming(false)
            }
          }}
          aria-label="Conversation title"
          maxLength={120}
          className="w-full rounded-lg border border-accent bg-surface px-2 py-1.5 text-sm outline-none"
        />
      </li>
    )
  }

  return (
    <li ref={rootRef} className="group relative">
      <button
        type="button"
        onClick={onSelect}
        onDoubleClick={() => {
          setDraft(c.title)
          setRenaming(true)
        }}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex w-full items-center gap-2 rounded-lg px-2 py-2 pr-9 text-left text-sm transition-colors hover:bg-surface-2',
          active && 'bg-surface-2 font-medium',
        )}
      >
        {c.pinned && <Pin size={12} className="shrink-0 text-muted" aria-label="Pinned" />}
        <span className="truncate">{c.title}</span>
        {generating && <span className="ml-auto h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-accent" aria-label="Generating" />}
      </button>
      <button
        type="button"
        aria-label={`Options for “${c.title}”`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
        className={cn(
          'absolute top-1/2 right-1 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-bg hover:text-fg',
          menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
      >
        <Ellipsis size={16} />
      </button>
      {menuOpen && (
        <div role="menu" className="absolute top-full right-1 z-30 mt-1 w-44 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-xl">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onTogglePin()
              setMenuOpen(false)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-surface-2"
          >
            {c.pinned ? <PinOff size={14} /> : <Pin size={14} />} {c.pinned ? 'Unpin' : 'Pin'}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              setDraft(c.title)
              setRenaming(true)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-surface-2"
          >
            <Pencil size={14} /> Rename
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (!confirmDelete) return setConfirmDelete(true)
              setMenuOpen(false)
              onDelete()
            }}
            className={cn('flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-danger hover:bg-danger/10', confirmDelete && 'bg-danger/10 font-medium')}
          >
            <Trash2 size={14} /> {confirmDelete ? 'Click to confirm' : 'Delete'}
          </button>
        </div>
      )}
    </li>
  )
}

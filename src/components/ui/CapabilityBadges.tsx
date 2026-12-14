import { Brain, Code, Eye, Mic, Wrench } from 'lucide-react'
import type { ModelCapability } from '../../lib/ollama/types'

const BADGES: Partial<Record<ModelCapability, { label: string; Icon: typeof Eye }>> = {
  vision: { label: 'Vision', Icon: Eye },
  audio: { label: 'Audio', Icon: Mic },
  tools: { label: 'Tools', Icon: Wrench },
  thinking: { label: 'Thinking', Icon: Brain },
  insert: { label: 'Code insert', Icon: Code },
}

export function CapabilityBadges({ capabilities }: { capabilities: ModelCapability[] }) {
  const shown = capabilities.filter((c) => BADGES[c])
  if (!shown.length) return null
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((c) => {
        const { label, Icon } = BADGES[c]!
        return (
          <span key={c} title={label} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
            <Icon size={11} aria-hidden="true" />
            {label}
          </span>
        )
      })}
    </span>
  )
}

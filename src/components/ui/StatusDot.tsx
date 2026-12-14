import type { ConnectionStatus } from '../../store/ollamaStore'
import { cn } from '../../lib/utils/format'
import { STATUS_LABEL as LABEL } from './statusLabels'


export function StatusDot({ status, className }: { status: ConnectionStatus; className?: string }) {
  return (
    <span className={cn('relative inline-flex h-2.5 w-2.5', className)} role="status" aria-label={LABEL[status]} title={LABEL[status]}>
      {status === 'online' && <span className="absolute inset-0 animate-ping rounded-full bg-success opacity-30 motion-reduce:hidden" />}
      <span
        className={cn(
          'relative inline-flex h-2.5 w-2.5 rounded-full',
          status === 'online' && 'bg-success',
          status === 'offline' && 'bg-danger',
          status === 'checking' && 'bg-warning',
        )}
      />
    </span>
  )
}

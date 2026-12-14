import type { ConnectionStatus } from '../../store/ollamaStore'

export const STATUS_LABEL: Record<ConnectionStatus, string> = {
  online: 'Ollama connected',
  offline: 'Ollama unreachable',
  checking: 'Checking Ollama…',
}

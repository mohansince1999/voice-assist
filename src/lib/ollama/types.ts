/** Subset of the Ollama HTTP API we use. https://github.com/ollama/ollama/blob/main/docs/api.md */

export type OllamaRole = 'system' | 'user' | 'assistant' | 'tool'

export interface OllamaMessage {
  role: OllamaRole
  content: string
  /** Base64 image data (no data: prefix). Only for vision-capable models. */
  images?: string[]
  thinking?: string
}

export interface OllamaModelDetails {
  family?: string
  families?: string[] | null
  parameter_size?: string
  quantization_level?: string
  context_length?: number
}

export interface OllamaTagModel {
  name: string
  model: string
  size: number
  modified_at: string
  digest: string
  details?: OllamaModelDetails
  capabilities?: string[]
}

export interface OllamaTagsResponse {
  models: OllamaTagModel[]
}

export interface OllamaShowResponse {
  capabilities?: string[]
  details?: OllamaModelDetails
  model_info?: Record<string, unknown>
  template?: string
  parameters?: string
}

export interface OllamaChatRequest {
  model: string
  messages: OllamaMessage[]
  stream?: boolean
  think?: boolean
  keep_alive?: string | number
  options?: Record<string, unknown>
}

export interface OllamaChatResponse {
  model: string
  created_at: string
  message: OllamaMessage
  done: boolean
  done_reason?: string
  total_duration?: number
  load_duration?: number
  eval_count?: number
  eval_duration?: number
}

/** Capabilities reported by Ollama that the app cares about. */
export type ModelCapability = 'completion' | 'vision' | 'audio' | 'tools' | 'thinking' | 'embedding' | 'insert'

export interface ModelInfo {
  name: string
  family?: string
  parameterSize?: string
  quantization?: string
  sizeBytes: number
  contextLength?: number
  capabilities: ModelCapability[]
}

export interface OllamaPsModel {
  name: string
  model: string
  size: number
  size_vram?: number
  expires_at?: string
}

export interface OllamaPsResponse {
  models: OllamaPsModel[]
}

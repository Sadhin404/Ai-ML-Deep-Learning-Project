export interface User { id: number | string; name: string; email: string }
export interface Doc {
  id: number | string; filename: string; file_type?: string; file_size?: number;
  pages?: number; chunk_count?: number; status?: string; progress?: number;
  error?: string | null; created_at?: string; processing_ms?: number | null;
  [k: string]: unknown;
}
export interface Source {
  document_id: number | string; filename: string; page?: number; chunk_index?: number;
  snippet?: string; text?: string; score?: number; [k: string]: unknown;
}
export interface Message {
  id?: number | string; role: string; content: string; provider?: string; model?: string;
  created_at?: string; sources?: Source[]; grounded?: boolean;
  retrieval_ms?: number; response_ms?: number;
}
export interface Conversation { id: number | string; title: string; created_at?: string; message_count?: number }
export interface Health { status?: string; llm_configured?: boolean; embedding_backend?: string; vector_backend?: string; llm_model?: string; [k: string]: unknown }
export interface Settings {
  theme?: string; embedding_model?: string; chunking_strategy?: string; chunk_size?: number;
  chunk_overlap?: number; top_k?: number; retrieval_method?: string; rerank?: boolean; llm_model?: string;
  [k: string]: unknown;
}
export const EMBEDDING_MODELS = ['all-MiniLM-L6-v2', 'all-mpnet-base-v2', 'BAAI/bge-small-en-v1.5'];
export const CHUNKING = [
  { value: 'fixed', label: 'Fixed-size' },
  { value: 'overlapping', label: 'Overlapping' },
  { value: 'semantic', label: 'Semantic' },
];

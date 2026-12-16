# Architecture — DocuMind AI

## System overview
```mermaid
flowchart LR
    U[User Browser<br/>React + TypeScript] -->|REST + JWT| API[FastAPI Backend]
    API --> AUTH[Auth<br/>PBKDF2 + HS256 JWT]
    API --> PIPE[Ingestion Pipeline]
    PIPE --> EXT[Extraction<br/>PyMuPDF / python-docx / TXT]
    EXT --> CH[Chunking<br/>fixed / overlapping / semantic]
    CH --> EMB[Embedding Interface<br/>Sentence Transformers / hashing fallback]
    EMB --> VS[(Vector Store<br/>ChromaDB / JSON fallback)]
    API --> RET[Retrieval<br/>dense / hybrid BM25 / rerank]
    RET --> VS
    API --> LLM[LLM Provider<br/>Gemini / extractive fallback]
    API --> DB[(SQLite<br/>users, documents, chunks,<br/>conversations, experiments)]
```

## End-to-End RAG workflow
```mermaid
sequenceDiagram
    participant U as User
    participant F as Frontend
    participant B as Backend
    participant V as Vector Store
    participant L as Gemini / Extractive
    U->>F: Upload PDF
    F->>B: POST /api/documents/upload
    B->>B: Extract text per page, detect scanned PDF
    B->>B: Chunk with page metadata, embed
    B->>V: Index vectors (stable chunk IDs)
    U->>F: Ask question
    F->>B: POST /api/chat
    B->>V: Retrieve Top-K (dense/hybrid, optional rerank)
    B->>L: Grounded prompt with retrieved evidence
    L-->>B: Answer with [filename p.X] citations
    B-->>F: Answer + sources (page, chunk, score, snippet)
    F-->>U: Clickable citations open PDF at cited page
```

## Design decisions
- **Provider abstractions** for embeddings, vector store, and LLM. Real backends
  (Sentence Transformers, ChromaDB, Gemini) activate via installation/env; honest,
  clearly-labeled fallbacks keep the full pipeline runnable CPU-only.
  `/api/health` always reports the active backends.
- **Metadata is never lost**: every chunk carries document ID, filename, page number,
  chunk index, text, and embedding-model identifier, in both SQLite and the vector store.
- **User isolation**: every query is scoped by the JWT user; document vectors are
  deleted with the document; duplicate uploads are detected by SHA-256 per user.
- **Grounded answering**: the LLM prompt treats document text as untrusted data
  (prompt-injection rule), forbids fabricated content, and requires citations that map
  to retrieved metadata. Below-threshold retrieval returns an explicit not-found answer.
- **Reproducible experiments**: configurations re-chunk and re-embed from stored page
  text and run against the same evaluation dataset version; config, dataset version,
  model IDs, metrics, latency, and errors are persisted.

## Data model
Users, Documents (incl. `pages_json` for re-chunking), DocumentChunks, Conversations,
Messages, Sources, Experiments, ExperimentResults, EvaluationDatasets,
EvaluationQuestions, UserSettings, UsageEvents (latency/model analytics).

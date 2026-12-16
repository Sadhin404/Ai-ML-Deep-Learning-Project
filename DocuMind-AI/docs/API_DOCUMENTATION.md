# API Documentation — DocuMind AI

Base URL: `http://localhost:8000` · Interactive docs: `/docs`
All endpoints except `/api/health` and auth require `Authorization: Bearer <JWT>`.

## Auth
| Method | Endpoint | Body | Returns |
|---|---|---|---|
| POST | `/api/auth/register` | `{name,email,password}` | `{access_token,token,token_type,user}` |
| POST | `/api/auth/login` | `{email,password}` | same |
| POST | `/api/auth/logout` | — | `{ok}` |
| GET | `/api/auth/me` | — | `{user}` |

## Documents
| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/documents/upload` | multipart `files[]` (or `file`), optional `chunking_strategy`, `chunk_size`, `chunk_overlap`, `embedding_model` |
| GET | `/api/documents` | user's documents with status/progress/pages/chunks |
| GET | `/api/documents/{id}` | one document |
| DELETE | `/api/documents/{id}` | deletes file, chunks, and vectors |
| POST | `/api/documents/{id}/reindex` | re-extract/chunk/embed |
| GET | `/api/documents/{id}/file` | original file (PDF viewer) |
| GET | `/api/documents/{id}/chunks` | chunk metadata |

Statuses: `uploaded`, `processing`, `indexed`, `failed`, `needs_ocr` (scanned PDF).

## Chat & Search
| Method | Endpoint | Body |
|---|---|---|
| POST | `/api/chat` | `{question, conversation_id?, document_ids?, top_k, retrieval_method: dense\|hybrid, rerank}` → answer, provider, grounded, sources[], latencies |
| POST | `/api/chat/regenerate` | `{message_id}` |
| GET | `/api/conversations` / `/api/conversations/{id}` | history with messages + sources |
| DELETE | `/api/conversations/{id}` | |
| POST | `/api/search` | `{query, top_k, document_ids?, page?}` → ranked passages with scores |

## Research
| Method | Endpoint | Body |
|---|---|---|
| POST | `/api/research/summary` | `{document_id, kind}` — summary, key_findings, objectives, methodology, limitations, research_gaps, conclusions, study_notes, qa_pairs |
| POST | `/api/research/compare` | `{document_ids:[a,b]}` → comparison rows with page refs |
| POST | `/api/research/extract-findings` | `{document_id}` |

## Analytics & Settings
- `GET /api/analytics/overview` — counts, storage, status counts, recent items
- `GET /api/analytics/performance` — avg retrieval/response/processing ms, questions/day, model usage
- `GET/PUT /api/settings` — theme, embedding/chunking/retrieval defaults (never returns API keys)
- `GET /api/health` — active LLM/embedding/vector backends

## Experiments & Evaluation
| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/evaluation/dataset` | JSON `{name, questions[]}` or file upload (JSON/CSV) |
| POST | `/api/evaluation/dataset/sample` | import labeled synthetic sample dataset |
| GET | `/api/evaluation/datasets` | |
| POST | `/api/evaluation/run` | `{dataset_id, top_k, retrieval_method, rerank}` → retrieval + answer metrics, per-question |
| GET | `/api/evaluation/results` | past runs |
| POST | `/api/experiments/run` | `{name, dataset_id, configurations[]}` |
| GET | `/api/experiments`, `/api/experiments/{id}`, `/api/experiments/{id}/results` | |
| GET | `/api/experiments/{id}/export?format=csv\|json` | downloadable results |

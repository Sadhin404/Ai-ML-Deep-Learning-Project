# DocuMind AI — Backend

FastAPI + SQLAlchemy (SQLite) RAG backend. Embeddings/vector store use
SentenceTransformers + ChromaDB when installed (`requirements-ml.txt`),
otherwise clearly-labeled deterministic fallbacks (reported in `/api/health`).
Gemini is used when `GEMINI_API_KEY` is set; otherwise answers are a labeled
extractive fallback composed only from retrieved sentences.

## Run
```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt        # core (lightweight)
# optional heavy ML stack: .venv/bin/pip install -r requirements-ml.txt
cp .env.example .env   # set GEMINI_API_KEY, JWT_SECRET; export vars or use your shell
export GEMINI_API_KEY=... JWT_SECRET=...
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
# or simply: ./run.sh
```
API docs: http://localhost:8000/docs · Health: http://localhost:8000/api/health
Frontend dev server expected at http://localhost:5173 (CORS allowed).

## Tests
```bash
.venv/bin/python -m pytest tests/ -q
```
Includes `tests/test_e2e_rag.py`: real generated PDF → upload → extract →
chunk → embed → vector store → question → retrieval → cited answer →
unsupported-question handling.

## Sample data
`sample_data/breast_ultrasound_thesis.pdf` (3 pages) and
`sample_data/sample_evaluation_dataset.json` (synthetic, labeled) — import via
`POST /api/evaluation/dataset/sample`.

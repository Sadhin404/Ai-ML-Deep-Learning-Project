# Installation — DocuMind AI

## Requirements
- Python 3.10+ (developed on 3.12)
- Node.js 18+ (developed on 24)
- Optional: a Google Gemini API key (free tier works) for LLM answers.
  Without it, the labeled extractive fallback answers from retrieved evidence only.

## Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows
# source .venv/bin/activate     # Linux/macOS
pip install -r requirements.txt
copy .env.example .env          # Windows; cp on Linux/macOS
```
Edit `.env`:
- `GEMINI_API_KEY` — your key (server-side only, never sent to the browser)
- `JWT_SECRET` — any long random string
- `EMBEDDING_MODEL` — `all-MiniLM-L6-v2` (default), `all-mpnet-base-v2`, or `BAAI/bge-small-en-v1.5`
- `CHUNK_SIZE`, `CHUNK_OVERLAP`, `MAX_UPLOAD_MB`, `DATA_DIR`, `DATABASE_URL` as needed

Run:
```bash
uvicorn app.main:app --reload --port 8000
```
API docs (Swagger): http://localhost:8000/docs · Health: http://localhost:8000/api/health

## Real ML backends (Sentence Transformers + ChromaDB)
The core install runs anywhere CPU-only with honest fallbacks (deterministic hashing
embeddings + persistent JSON vector store), always reported in `/api/health`.
For the research configuration:
```bash
pip install -r requirements-ml.txt
```
Restart the backend. Sentence Transformers embeddings and persistent ChromaDB are
then used automatically — no code change. First run downloads the embedding model.
Note: vectors from different embedding models are never mixed; reindex documents
after switching models (Documents page → Reindex).

## Frontend
```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```
`frontend/.env` can set `VITE_API_URL` (default `http://localhost:8000`).
Production build: `npm run build` → `frontend/dist/` (serve with any static host;
set `VITE_API_URL` to the deployed backend URL before building).

## Tests
```bash
cd backend
.venv\Scripts\python -m pytest tests -q     # Windows
.venv/bin/python -m pytest tests -q         # Linux/macOS
```

## Deployment notes
- Backend: any host that runs Python (Render/Railway/VPS). Set env vars there;
  use a persistent disk for `DATA_DIR` (uploads, vector store, SQLite).
  For multi-instance deployment move to PostgreSQL + hosted ChromaDB.
- Frontend: static hosting (Netlify/Vercel/HF Static) with `VITE_API_URL` pointing
  to the backend; add the frontend origin to backend CORS if not localhost.
- Never put `GEMINI_API_KEY` in frontend env or code.

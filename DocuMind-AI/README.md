<div align="center">

<img src="assets/banner.svg" alt="DocuMind AI" width="100%"/>

<br/>

[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![ChromaDB](https://img.shields.io/badge/ChromaDB-Vector%20DB-FF6B35?style=for-the-badge)](https://www.trychroma.com)
[![Gemini](https://img.shields.io/badge/Google%20Gemini-LLM-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)

### Your Documents. One Intelligent Knowledge Space.

Upload a PDF, ask questions in **Bangla or English**, and get answers grounded in your
document — with the exact **page citation** for every claim.

<br/>

<a href="https://sadhin404-documind-ai.hf.space">
  <img src="https://img.shields.io/badge/%F0%9F%9A%80%20LIVE%20WEBSITE-Try%20DocuMind%20AI%20Now-6d5cff?style=for-the-badge" alt="Live Website" height="42"/>
</a>

**Live link:** https://sadhin404-documind-ai.hf.space — no account needed, continue as guest.

</div>

---

## ✨ Features

| Feature | What it does |
|---|---|
| 💬 **Chat with your PDF** | Upload PDF / DOCX / TXT directly in chat and ask anything about it |
| 📌 **Page-level citations** | Every grounded answer shows `[filename p.X]` with the source excerpt |
| 🇧🇩 **Bangla + English** | Ask in Bangla script, romanized Bangla, or English — the answer follows your language; Bangla PDFs work too |
| 🔒 **Only document mode** | Answers come strictly from your document, never from outside knowledge |
| 🌐 **Answer beyond the PDF** | Document answer first, then clearly separated general knowledge |
| 🎯 **Focus topic mode** | Add 1–10 course topics (e.g. DSA, DBMS) and Gemini answers only within them |
| 🔬 **Research mode** | One-tap summary, key findings, methodology, limitations, study notes |
| 📝 **Exam mode (quiz)** | Auto-generated MCQs from your document with scoring and explanations |
| 📅 **Study mode** | Study schedule builder, focus timer, and progress dashboard |
| 👤 **Guest mode** | Try instantly without an account; registered users keep their library |
| 📄 **Chat export** | Export any conversation as a styled PDF or Markdown file |
| 🧪 **Experiment & evaluation** | Chunking/retrieval comparison with Precision@K, Recall@K, MRR, nDCG |

## 🏗️ How It Works

<div align="center">
<img src="assets/architecture.png" alt="DocuMind AI system architecture" width="88%"/>
<br/><br/>
<img src="assets/pipeline.png" alt="RAG pipeline" width="88%"/>
</div>

**Pipeline:** upload → text extraction with real page numbers (PyMuPDF) → chunking
(fixed / overlapping / semantic) → embeddings → ChromaDB vector index → dense + hybrid
BM25 retrieval → lexical reranking → Gemini generates the answer from the retrieved
excerpts only, with citations.

**Provider fallback chain:** Gemini → Groq → OpenRouter → Ollama → a clearly labelled
extractive fallback, so the system keeps answering honestly even when a free-tier
quota runs out. Outside information is never presented as document content.

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide, Recharts |
| Backend | Python, FastAPI, Pydantic, SQLAlchemy, SQLite |
| Retrieval | ChromaDB, Sentence Transformers (supported), BM25 hybrid search, reranking |
| LLM | Google Gemini (`gemini-3.5-flash-lite` / `gemini-3.5-flash`), Groq, OpenRouter, Ollama |
| Documents | PyMuPDF (PDF), python-docx (DOCX), plain text |
| Auth | JWT, per-user data isolation, ephemeral guest sessions |

## 🚀 Run Locally

### 1. Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate   |   Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env        # then put your own GEMINI_API_KEY in .env
uvicorn app.main:app --reload --port 8000
```

Optional ML extras (Sentence Transformers embeddings + ChromaDB):

```bash
pip install -r requirements-ml.txt
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

The frontend talks to the backend at `http://localhost:8000` by default
(see `frontend/.env.example`).

### 3. Tests

```bash
cd backend
pytest             # 15 tests: auth, isolation, RAG end-to-end, evaluation
```

## 📁 Project Structure

```text
DocuMind-AI/
├── frontend/            # React + TypeScript + Vite app
│   └── src/
│       ├── pages/       # Landing, Dashboard, Documents, Chat, Study, About Us, Settings…
│       ├── components/  # Layout, PDF viewer, quiz panel, UI kit
│       └── assets/      # Developer photo
├── backend/             # FastAPI service
│   ├── app/             # extraction, chunking, embeddings, retrieval, LLM chain, services
│   └── tests/           # pytest suite
├── docs/                # Installation, architecture, API, methodology, experiment guide
├── sample_data/         # Sample thesis PDF + labelled evaluation set
├── assets/              # README banner and diagrams
└── .env.example         # Configuration template (never commit a real key)
```

## ✅ Verified Results

- **Backend tests:** 15/15 pytest passed.
- **Live QA:** 33/33 end-to-end checks passed on the deployed site (guest flow, Bangla
  and cross-language questions, all chat modes, quiz generation, user isolation).
- **Evaluation sample:** Precision@K 0.3333, Recall@K / MRR / nDCG@K 1.0000 on the
  bundled **synthetic, clearly labelled** evaluation set — a pipeline sanity check,
  not a benchmark claim.

## ⚠️ Honest Notes

- If Sentence Transformers is not installed, a deterministic hashing-embedding
  fallback is used and reported openly in `/api/health`.
- Free LLM tiers have daily request limits (Gemini Flash-Lite ≈ 500/day); the
  fallback chain above keeps the app usable when a quota ends.
- Scanned-image PDFs without a text layer are flagged as `needs_ocr` instead of
  being silently mis-indexed.
- Study mode schedules are stored in the browser (localStorage).

## 👨‍💻 Developer

<table>
<tr>
<td width="220" valign="top">
<img src="frontend/src/assets/shadhin.jpg" alt="Shadhin Khan" width="200" style="border-radius:16px"/>
</td>
<td valign="top">

**Shadhin Khan**

- **Student ID:** 0572310005101003
- **Batch:** 27th (Spring-2023)
- **Department:** Computer Science & Engineering
- **University:** First Capital University of Bangladesh, Chuadanga
- **Supervisor:** Md. Rashed Billah, Lecturer, CSE
- **Co-supervisor:** Nurunnahar Tisha, Lecturer, CSE

</td>
</tr>
</table>

## 📄 License
MIT — free to use for learning and research. If this project helps you, a ⭐ on the
repository means a lot.

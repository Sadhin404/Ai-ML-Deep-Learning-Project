<div align="center">

<img src="assets/banner.svg" alt="DocuMind AI — An LLM-Driven Retrieval-Augmented Generation System for Intelligent Academic Document Analysis" width="100%"/>

<br/>

# 📚 DocuMind AI

### Your Documents. One Intelligent Knowledge Space.

Upload a PDF, ask questions in **Bangla or English**, and get answers grounded in your
document — with the exact **page citation** for every claim.

<br/>

[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-Build-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)

[![Python](https://img.shields.io/badge/Python-Backend-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-API-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![ChromaDB](https://img.shields.io/badge/ChromaDB-Vector%20DB-FF6B35?style=for-the-badge)](https://www.trychroma.com)
[![Google Gemini](https://img.shields.io/badge/Google%20Gemini-LLM-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev)

[![Status](https://img.shields.io/badge/Status-Live-22C55E?style=for-the-badge)](https://sadhin404-documind-ai.hf.space)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge)](https://opensource.org/licenses/MIT)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-6D5CFF?style=for-the-badge)](#-contributing)

<br/>

<a href="https://sadhin404-documind-ai.hf.space">
  <img src="https://img.shields.io/badge/%F0%9F%9A%80%20LIVE%20WEBSITE-Try%20DocuMind%20AI%20Now-6d5cff?style=for-the-badge" alt="Try DocuMind AI live" height="46"/>
</a>

<br/><br/>

**🌐 Live:** [sadhin404-documind-ai.hf.space](https://sadhin404-documind-ai.hf.space)
&nbsp;·&nbsp; No account needed — continue as guest
&nbsp;·&nbsp; [About the developer](#-developer)

</div>

<img src="assets/divider.svg" alt="" width="100%"/>

## ✨ Why DocuMind AI?

Students read long papers, slides, and reports — then struggle to find one answer buried
on page 37. DocuMind AI turns those documents into a searchable knowledge space:
ask in your own language, get a clear answer, and **verify it instantly** from the cited page.

| 💡 Problem | ✅ DocuMind AI answer |
|---|---|
| Long PDFs are hard to search | Chat directly with the document |
| AI answers can be invented | Grounded answers with `[filename p.X]` citations |
| English-only tools exclude many students | Bangla script, romanized Bangla, and English supported |
| Revision feels scattered | Quiz, study notes, schedules, and progress in one place |

## 🚀 Features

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

<img src="assets/divider.svg" alt="" width="100%"/>

## 🏗️ How It Works

<table align="center">
  <tr>
    <td align="center" width="50%">
      <img src="assets/architecture.png" alt="DocuMind AI system architecture" width="420"/>
      <br/>
      <sub><b>System architecture</b> — React frontend, FastAPI backend, ChromaDB, and the LLM provider chain</sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/pipeline.png" alt="DocuMind AI RAG pipeline" width="420"/>
      <br/>
      <sub><b>RAG pipeline</b> — from PDF upload to a grounded, page-cited answer</sub>
    </td>
  </tr>
</table>

<br/>

1. **📤 Upload** — PDF, DOCX, or TXT is extracted with real page numbers (PyMuPDF).
2. **✂️ Chunk** — text is split with fixed, overlapping, or semantic chunking.
3. **🧭 Embed & index** — chunks are embedded and stored in ChromaDB.
4. **🔎 Retrieve** — dense search + hybrid BM25, followed by lexical reranking.
5. **🤖 Generate** — Gemini answers from the retrieved excerpts only, with citations.
6. **📌 Verify** — click a citation to jump to the exact source page.

> **Provider fallback chain:** Gemini → Groq → OpenRouter → Ollama → a clearly labelled
> extractive fallback. The system keeps answering honestly even when a free-tier quota
> runs out, and outside information is never presented as document content.

## 🎛️ Chat Modes

| Mode | Best for | Answer source |
|---|---|---|
| 🔒 **Only document** | Thesis, report, and exam answers that must stay exact | Your document only, with citations |
| 🌐 **Beyond the PDF** | Understanding a topic more deeply | Document first, general knowledge clearly separated |
| 🎯 **Focus topic** | Course-wise study (DSA, DBMS, …) | Gemini, restricted to your chosen topics |
| 🔬 **Research** | Summaries, findings, methodology, limitations | Your document, structured for research |
| 📝 **Exam quiz** | Self-testing before an exam | MCQs generated from your document |

<img src="assets/divider.svg" alt="" width="100%"/>

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| 🎨 **Frontend** | React 18 · TypeScript · Vite · Tailwind CSS · Framer Motion · Lucide · Recharts |
| ⚙️ **Backend** | Python · FastAPI · Pydantic · SQLAlchemy · SQLite |
| 🔎 **Retrieval** | ChromaDB · Sentence Transformers (supported) · BM25 hybrid search · reranking |
| 🤖 **LLM** | Google Gemini (`gemini-3.5-flash-lite` / `gemini-3.5-flash`) · Groq · OpenRouter · Ollama |
| 📄 **Documents** | PyMuPDF (PDF) · python-docx (DOCX) · plain text |
| 🔐 **Auth** | JWT · per-user data isolation · ephemeral guest sessions |

## ✅ Verified Results

| Check | Result |
|---|---|
| 🧪 Backend test suite | **15/15 pytest passed** |
| 🌐 Live end-to-end QA | **33/33 checks passed** on the deployed site |
| 🇧🇩 Bangla & cross-language QA | Bangla PDF, Bangla questions, and English questions on Bangla documents verified |
| 🎛️ Chat modes | Only document, Beyond PDF, Focus topic, Research, and Exam quiz verified live |
| 📊 Evaluation sample | Precision@K **0.3333** · Recall@K / MRR / nDCG@K **1.0000** on the bundled synthetic, clearly labelled set |

<sub>The evaluation sample is a pipeline sanity check, not a benchmark claim.</sub>

<img src="assets/divider.svg" alt="" width="100%"/>

## 🚀 Run Locally

### 1️⃣ Backend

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

### 2️⃣ Frontend

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

The frontend talks to the backend at `http://localhost:8000` by default
(see `frontend/.env.example`).

### 3️⃣ Tests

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
├── assets/              # Animated README banner, divider, and diagrams
└── .env.example         # Configuration template (never commit a real key)
```

## ⚠️ Honest Notes

- If Sentence Transformers is not installed, a deterministic hashing-embedding
  fallback is used and reported openly in `/api/health`.
- Free LLM tiers have daily request limits (Gemini Flash-Lite ≈ 500/day); the
  fallback chain above keeps the app usable when a quota ends.
- Scanned-image PDFs without a text layer are flagged as `needs_ocr` instead of
  being silently mis-indexed.
- Study mode schedules are stored in the browser (localStorage).

<img src="assets/divider.svg" alt="" width="100%"/>

## 👨‍💻 Developer

<table>
<tr>
<td width="220" valign="top">
<img src="frontend/src/assets/shadhin.jpg" alt="Shadhin Khan" width="200" style="border-radius:16px"/>
</td>
<td valign="top">

### Shadhin Khan

- **Student ID:** 0572310005101003
- **Batch:** 27th (Spring-2023)
- **Department:** Computer Science & Engineering
- **University:** First Capital University of Bangladesh, Chuadanga
- **Supervisor:** Md. Rashed Billah, Lecturer, CSE
- **Co-supervisor:** Nurunnahar Tisha, Lecturer, CSE

</td>
</tr>
</table>

## 🤝 Contributing

Issues, ideas, and pull requests are welcome. Please keep changes honest and tested:
no invented metrics, no unlabelled fallbacks, and never commit a real API key.

## 📄 License

**MIT** — free to use for learning and research.
If this project helps you, a ⭐ on the repository means a lot.

<div align="center">

<img src="assets/divider.svg" alt="" width="100%"/>

**DocuMind AI** · Upload · Ask · Verify — with page citations 📌

Made with ❤️ by **Shadhin Khan** · CSE, First Capital University of Bangladesh

</div>

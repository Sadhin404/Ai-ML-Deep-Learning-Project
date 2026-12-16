/**
 * DocuMind AI — browser-local RAG engine.
 *
 * Implements the same REST contract as the FastAPI backend, entirely in the
 * browser, for static hosting (e.g. a Hugging Face Static Space) where no
 * server can run. Honest by design:
 *  - embeddings are TF-IDF computed in the browser ("browser-tfidf"),
 *  - the vector store is localStorage ("browser-local"),
 *  - answers are extractive, composed only from retrieved sentences with
 *    [filename p.X] citations ("extractive-fallback") — no LLM, no Gemini,
 *    no ChromaDB is pretended to exist.
 * Data lives only in this browser (localStorage key documind-local-db-v1),
 * isolated per locally-registered user.
 */

const DB_KEY = 'documind-local-db-v1';
const MAX_FILE_BYTES = 25 * 1024 * 1024;

export class LocalError extends Error {
  status: number;
  constructor(msg: string, status = 400) { super(msg); this.status = status; }
}

/* ---------------- types / DB ---------------- */
interface LUser { id: number; name: string; email: string; salt: string; passHash: string; created_at: string }
interface LChunk { chunk_id: string; document_id: number; filename: string; page: number; chunk_index: number; text: string }
interface LDoc {
  id: number; user_id: number; filename: string; file_type: string; file_size: number;
  status: string; progress: number; error: string | null; page_count: number;
  pages_text: string[]; chunks: LChunk[]; hash: string; file_b64: string | null;
  chunking_strategy: string; chunk_size: number; chunk_overlap: number;
  embedding_model: string; processing_ms: number | null; created_at: string;
}
interface LSource { document_id: number; filename: string; page: number; chunk_id: string; chunk_index: number; snippet: string; text: string; score: number }
interface LMessage {
  id: number; role: string; content: string; provider?: string; model?: string;
  grounded?: boolean; sources: LSource[]; retrieval_ms?: number; response_ms?: number; created_at: string;
}
interface LConversation { id: number; user_id: number; title: string; messages: LMessage[]; created_at: string; updated_at: string }
interface LDataset { id: number; user_id: number; name: string; is_synthetic: boolean; questions: any[]; created_at: string }
interface LExperiment {
  id: number; user_id: number; name: string; dataset_id: number; dataset_name: string;
  configurations: any[]; results: any[]; created_at: string;
}
interface LEvent { user_id: number; kind: string; model: string; retrieval_ms: number | null; response_ms: number | null; created_at: string }
interface DB {
  users: LUser[]; sessions: Record<string, number>; documents: LDoc[];
  conversations: LConversation[]; datasets: LDataset[]; experiments: LExperiment[];
  settings: Record<string, any>; events: LEvent[]; seq: Record<string, number>;
}

function emptyDb(): DB {
  return { users: [], sessions: {}, documents: [], conversations: [], datasets: [], experiments: [], settings: {}, events: [], seq: {} };
}
function loadDb(): DB {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return { ...emptyDb(), ...JSON.parse(raw) };
  } catch { /* corrupted storage -> start clean rather than crash */ }
  return emptyDb();
}
function saveDb(db: DB) {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
  catch {
    throw new LocalError('Browser storage is full. Delete some documents or upload smaller files (browser-local mode stores documents in this browser only).', 413);
  }
}
const nextId = (db: DB, kind: string) => (db.seq[kind] = (db.seq[kind] || 0) + 1);
const now = () => new Date().toISOString();
const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/* ---------------- text utilities (pure, testable) ---------------- */
const STOP = new Set('the a an and or of to in is are was were be been for on with as by at from that this it its into not no we our their they them then than so such can could may might also using used use per via et al'.split(' '));
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9\-.]*/g) || [])
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((t) => t.length > 1 && !STOP.has(t));
}
export function splitSentences(text: string): string[] {
  return text.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9(])/)
    .map((s) => s.trim()).filter((s) => s.length > 25);
}

export interface ChunkOpts { strategy: string; size: number; overlap: number }
export function chunkPages(pages: string[], filename: string, docId: number, opts: ChunkOpts): LChunk[] {
  const size = Math.max(200, opts.size || 800);
  const overlap = Math.min(Math.max(0, opts.overlap || 0), Math.floor(size / 2));
  const chunks: LChunk[] = [];
  let idx = 0;
  const push = (page: number, text: string) => {
    const t = text.trim();
    if (t.length < 20) return;
    chunks.push({ chunk_id: `doc${docId}-chunk${idx}`, document_id: docId, filename, page, chunk_index: idx, text: t });
    idx++;
  };
  pages.forEach((pageText, pi) => {
    const page = pi + 1;
    const text = pageText.replace(/[ \t]+/g, ' ').trim();
    if (!text) return;
    if (opts.strategy === 'semantic') {
      // Group consecutive sentences; start a new chunk at paragraph breaks or
      // when the topic (content-word overlap with the running chunk) shifts.
      const paras = text.split(/\n\s*\n/);
      let cur = '';
      for (const para of paras) {
        for (const sent of splitSentences(para).length ? splitSentences(para) : [para]) {
          const overlapScore = cur ? jaccard(new Set(tokenize(cur)), new Set(tokenize(sent))) : 1;
          if (cur && (cur.length + sent.length > size || (cur.length > size * 0.45 && overlapScore < 0.04))) {
            push(page, cur); cur = sent;
          } else cur = cur ? `${cur} ${sent}` : sent;
        }
        if (cur.length > size * 0.7) { push(page, cur); cur = ''; }
      }
      if (cur) push(page, cur);
    } else {
      const step = opts.strategy === 'fixed' ? size : Math.max(50, size - overlap);
      for (let start = 0; start < text.length; start += step) {
        let end = Math.min(text.length, start + size);
        if (end < text.length) {
          const cut = Math.max(text.lastIndexOf('. ', end), text.lastIndexOf(' ', end));
          if (cut > start + size * 0.5) end = cut + 1;
        }
        push(page, text.slice(start, end));
        if (end >= text.length) break;
      }
    }
  });
  return chunks;
}
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0; a.forEach((x) => { if (b.has(x)) inter++; });
  return inter / (a.size + b.size - inter);
}

/* ---------------- retrieval: TF-IDF cosine + BM25 hybrid + lexical rerank ---------------- */
interface Scored { chunk: LChunk; score: number }
export function retrieve(chunks: LChunk[], query: string, topK: number, method = 'dense', rerank = false): Scored[] {
  const qTokens = tokenize(query);
  if (!chunks.length || !qTokens.length) return [];
  const N = chunks.length;
  const docTokens = chunks.map((c) => tokenize(c.text));
  const df = new Map<string, number>();
  docTokens.forEach((toks) => new Set(toks).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const idf = (t: string) => Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5)) + 1;
  const avgLen = docTokens.reduce((s, t) => s + t.length, 0) / Math.max(1, N);
  const qTf = new Map<string, number>();
  qTokens.forEach((t) => qTf.set(t, (qTf.get(t) || 0) + 1));
  const qVec = new Map([...qTf].map(([t, c]) => [t, (1 + Math.log(c)) * idf(t)]));
  const qNorm = Math.sqrt([...qVec.values()].reduce((s, v) => s + v * v, 0)) || 1;

  const scored = chunks.map((chunk, i) => {
    const toks = docTokens[i];
    const tf = new Map<string, number>();
    toks.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
    let dot = 0, norm = 0, bm25 = 0;
    tf.forEach((c, t) => { const w = (1 + Math.log(c)) * idf(t); norm += w * w; });
    qVec.forEach((qw, t) => {
      const c = tf.get(t) || 0;
      if (!c) return;
      dot += qw * (1 + Math.log(c)) * idf(t);
      const k1 = 1.5, b = 0.75;
      bm25 += idf(t) * (c * (k1 + 1)) / (c + k1 * (1 - b + b * (toks.length / (avgLen || 1))));
    });
    const cosine = dot / (qNorm * (Math.sqrt(norm) || 1));
    return { chunk, cosine, bm25 };
  });
  const maxBm = Math.max(...scored.map((s) => s.bm25), 1e-9);
  let out: Scored[] = scored.map((s) => ({
    chunk: s.chunk,
    score: method === 'hybrid' ? 0.6 * s.cosine + 0.4 * (s.bm25 / maxBm) * Math.max(s.cosine, 0.15) : s.cosine,
  })).filter((s) => s.score > 0);
  if (rerank) {
    const qLower = query.toLowerCase();
    out = out.map((s) => {
      const toks = new Set(tokenize(s.chunk.text));
      const coverage = qTokens.filter((t) => toks.has(t)).length / qTokens.length;
      const phrase = s.chunk.text.toLowerCase().includes(qLower) ? 0.15 : 0;
      return { chunk: s.chunk, score: Math.min(1, s.score * (0.7 + 0.5 * coverage) + phrase) };
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, Math.max(1, topK));
}

const toSource = (s: Scored): LSource => ({
  document_id: s.chunk.document_id, filename: s.chunk.filename, page: s.chunk.page,
  chunk_id: s.chunk.chunk_id, chunk_index: s.chunk.chunk_index,
  snippet: s.chunk.text.slice(0, 320), text: s.chunk.text, score: round(s.score),
});

/** Extractive grounded answer: best sentences only, each with its citation. */
export function extractiveAnswer(question: string, hits: Scored[]): { answer: string; grounded: boolean } {
  const qTokens = new Set(tokenize(question));
  if (!hits.length || hits[0].score < 0.04) {
    return {
      grounded: false,
      answer: 'I could not find this information in your uploaded documents. Try rephrasing the question, or upload a document that covers this topic. (Browser-local extractive mode: answers come only from retrieved document text, nothing is invented.)',
    };
  }
  const candidates: { sent: string; score: number; src: Scored }[] = [];
  for (const hit of hits.slice(0, 5)) {
    for (const sent of splitSentences(hit.chunk.text)) {
      const toks = new Set(tokenize(sent));
      const overlap = [...qTokens].filter((t) => toks.has(t)).length;
      if (overlap === 0) continue;
      candidates.push({ sent, score: overlap / Math.max(1, qTokens.size) + hit.score, src: hit });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const picked: typeof candidates = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    const key = c.sent.toLowerCase().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key); picked.push(c);
    if (picked.length >= 4) break;
  }
  if (!picked.length) {
    const h = hits[0];
    return { grounded: true, answer: `${h.chunk.text.slice(0, 420).trim()} [${h.chunk.filename} p.${h.chunk.page}]` };
  }
  return {
    grounded: true,
    answer: picked.map((p) => `${p.sent} [${p.src.chunk.filename} p.${p.src.chunk.page}]`).join(' '),
  };
}

/* ---------------- metrics (pure) ---------------- */
export function retrievalMetrics(rankedRelevant: boolean[], totalRelevant: number, k: number) {
  const top = rankedRelevant.slice(0, k);
  const hits = top.filter(Boolean).length;
  const firstIdx = rankedRelevant.findIndex(Boolean);
  let dcg = 0, idcg = 0;
  top.forEach((rel, i) => { if (rel) dcg += 1 / Math.log2(i + 2); });
  for (let i = 0; i < Math.min(k, totalRelevant); i++) idcg += 1 / Math.log2(i + 2);
  return {
    precision_at_k: round(k ? hits / k : 0),
    recall_at_k: round(totalRelevant ? hits / totalRelevant : 0),
    mrr: round(firstIdx >= 0 ? 1 / (firstIdx + 1) : 0),
    ndcg_at_k: round(idcg ? dcg / idcg : 0),
    hit: hits > 0, rank: firstIdx >= 0 ? firstIdx + 1 : null,
  };
}
const tokenOverlap = (a: string, b: string) => {
  const A = new Set(tokenize(a)), B = new Set(tokenize(b));
  if (!A.size) return 0;
  return [...A].filter((t) => B.has(t)).length / A.size;
};

/* ---------------- auth helpers ---------------- */
async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const rand = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
function currentUser(db: DB): LUser {
  const tok = localStorage.getItem('documind-token') || '';
  const uid = db.sessions[tok];
  const user = db.users.find((u) => u.id === uid);
  if (!user) throw new LocalError('Not signed in. Please log in again.', 401);
  return user;
}
const publicUser = (u: LUser) => ({ id: u.id, name: u.name, email: u.email });

/* ---------------- document extraction ---------------- */
function pseudoPages(text: string, size = 3000): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const pages: string[] = [];
  for (let i = 0; i < clean.length; i += size) pages.push(clean.slice(i, i + size));
  return pages;
}
async function extractPdf(bytes: ArrayBuffer): Promise<string[]> {
  const pdfjs: any = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    let text = '';
    for (const item of tc.items as any[]) {
      text += item.str + (item.hasEOL ? '\n' : ' ');
    }
    pages.push(text.trim());
  }
  return pages;
}
async function extractDocx(bytes: ArrayBuffer): Promise<string[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(bytes);
  const xmlFile = zip.file('word/document.xml');
  if (!xmlFile) throw new Error('Invalid DOCX file (word/document.xml missing).');
  const xml = await xmlFile.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const paras: string[] = [];
  doc.getElementsByTagName('w:p') && Array.from(doc.getElementsByTagName('w:p')).forEach((p) => {
    const t = Array.from(p.getElementsByTagName('w:t')).map((n) => n.textContent || '').join('');
    if (t.trim()) paras.push(t.trim());
  });
  return pseudoPages(paras.join('\n\n'));
}
function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const docView = (d: LDoc) => ({
  id: d.id, filename: d.filename, file_type: d.file_type, file_size: d.file_size,
  status: d.status, progress: d.progress, error: d.error,
  page_count: d.page_count, pages: d.page_count,
  chunk_count: d.chunks.length, chunks: d.chunks.length,
  processing_ms: d.processing_ms, created_at: d.created_at,
  chunking_strategy: d.chunking_strategy, chunk_size: d.chunk_size, chunk_overlap: d.chunk_overlap,
  embedding_model: d.embedding_model, embedding_backend: 'browser-tfidf',
});
const userDocs = (db: DB, uid: number) => db.documents.filter((d) => d.user_id === uid);
const indexedChunks = (db: DB, uid: number, docIds?: any[] | null): LChunk[] =>
  userDocs(db, uid)
    .filter((d) => d.status === 'indexed')
    .filter((d) => !docIds?.length || docIds.some((id) => String(id) === String(d.id)))
    .flatMap((d) => d.chunks);
const logEvent = (db: DB, uid: number, kind: string, retrieval_ms: number | null, response_ms: number | null) =>
  db.events.push({ user_id: uid, kind, model: 'extractive (browser)', retrieval_ms, response_ms, created_at: now() });

const DEFAULT_SETTINGS = {
  theme: 'dark', embedding_model: 'all-MiniLM-L6-v2', chunking_strategy: 'overlapping',
  chunk_size: 800, chunk_overlap: 120, top_k: 5, retrieval_method: 'dense', rerank: false, llm_model: '',
};
const settingsView = (db: DB, uid: number) => ({
  ...DEFAULT_SETTINGS, ...(db.settings[String(uid)] || {}),
  embedding_backend: 'browser-tfidf', vector_backend: 'browser-local',
  llm_configured: false, llm_provider: 'extractive-fallback', mode: 'browser-local',
});

/* ---------------- research extraction ---------------- */
const KIND_KEYWORDS: Record<string, string[]> = {
  objectives: ['objective', 'aim', 'purpose', 'goal', 'propose', 'proposed'],
  methodology: ['method', 'methodology', 'dataset', 'trained', 'training', 'model', 'approach', 'experiment', 'epochs', 'optimizer'],
  key_findings: ['accuracy', 'result', 'achieved', 'outperformed', 'score', 'found', 'shows', 'improved'],
  limitations: ['limitation', 'limited', 'however', 'challenge', 'small dataset', 'future work'],
  research_gaps: ['gap', 'future', 'remains', 'unexplored', 'further research', 'open problem'],
  conclusions: ['conclusion', 'conclude', 'in summary', 'overall', 'demonstrates'],
};
function keySentences(doc: LDoc, keywords: string[] | null, limit = 6): { sent: string; page: number }[] {
  const all: { sent: string; page: number; score: number }[] = [];
  const freq = new Map<string, number>();
  doc.pages_text.forEach((t) => tokenize(t).forEach((w) => freq.set(w, (freq.get(w) || 0) + 1)));
  doc.pages_text.forEach((pageText, pi) => {
    for (const sent of splitSentences(pageText)) {
      const toks = tokenize(sent);
      let score = toks.reduce((s, w) => s + Math.log(1 + (freq.get(w) || 0)), 0) / Math.max(8, toks.length);
      if (keywords) {
        const lower = sent.toLowerCase();
        const hits = keywords.filter((k) => lower.includes(k)).length;
        if (!hits) continue;
        score += hits * 2;
      }
      all.push({ sent, page: pi + 1, score });
    }
  });
  const seen = new Set<string>();
  return all.sort((a, b) => b.score - a.score)
    .filter((s) => { const k = s.sent.toLowerCase().slice(0, 70); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit).sort((a, b) => a.page - b.page);
}
function researchContent(doc: LDoc, kind: string): { title: string; content: string; sources: LSource[] } {
  const titles: Record<string, string> = {
    summary: 'Summary', key_findings: 'Key findings', objectives: 'Research objectives',
    methodology: 'Methodology', limitations: 'Limitations', research_gaps: 'Research gaps',
    conclusions: 'Conclusions', study_notes: 'Study notes', qa_pairs: 'Q&A pairs',
  };
  const cite = (s: { sent: string; page: number }) => `${s.sent} [${doc.filename} p.${s.page}]`;
  let content: string;
  if (kind === 'summary') {
    content = keySentences(doc, null, 7).map(cite).join(' ');
  } else if (kind === 'study_notes') {
    content = keySentences(doc, null, 10).map((s) => `- ${cite(s)}`).join('\n');
  } else if (kind === 'qa_pairs') {
    content = keySentences(doc, null, 6).map((s, i) => {
      const topic = tokenize(s.sent).slice(0, 4).join(' ');
      return `**Q${i + 1}. What does the document say about ${topic}?**\n${cite(s)}`;
    }).join('\n\n');
  } else {
    const found = keySentences(doc, KIND_KEYWORDS[kind] || null, 6);
    content = found.length
      ? found.map((s) => `- ${cite(s)}`).join('\n')
      : `No explicit ${titles[kind]?.toLowerCase() || kind} statements were found in this document by extractive search. This is reported honestly rather than invented — try the Summary view or ask in Chat.`;
  }
  const sources: LSource[] = doc.chunks.slice(0, 3).map((c) => ({
    document_id: doc.id, filename: doc.filename, page: c.page, chunk_id: c.chunk_id,
    chunk_index: c.chunk_index, snippet: c.text.slice(0, 320), text: c.text, score: 1,
  }));
  return { title: `${titles[kind] || kind} — ${doc.filename}`, content, sources };
}

/* ---------------- evaluation / experiments ---------------- */
const SAMPLE_QUESTIONS = [
  { question: 'What is the objective of this research?', reference_answer: 'To classify breast ultrasound images into benign, malignant, and normal categories.', expected_document: 'breast_ultrasound_thesis.pdf', expected_pages: [1], relevant_evidence: 'objective of this research is to classify breast ultrasound images' },
  { question: 'Which optimizer was used for training?', reference_answer: 'The AdamW optimizer with cross entropy loss for fifty epochs.', expected_document: 'breast_ultrasound_thesis.pdf', expected_pages: [2], relevant_evidence: 'trained for fifty epochs using the AdamW optimizer' },
  { question: 'What accuracy did the EfficientNet-B3 ensemble achieve?', reference_answer: '96.58 percent accuracy on the test set.', expected_document: 'breast_ultrasound_thesis.pdf', expected_pages: [3], relevant_evidence: 'achieved an accuracy of 96.58 percent' },
  { question: 'How was Grad-CAM used in the study?', reference_answer: 'Grad-CAM generated visual explanations for every prediction.', expected_document: 'breast_ultrasound_thesis.pdf', expected_pages: [2], relevant_evidence: 'Grad-CAM was used to generate visual explanations' },
];
function isRelevant(chunk: LChunk, q: any): boolean {
  const docOk = !q.expected_document ||
    String(q.expected_document) === String(chunk.document_id) ||
    String(q.expected_document).toLowerCase() === chunk.filename.toLowerCase();
  const pages: number[] = Array.isArray(q.expected_pages) ? q.expected_pages.map(Number) : [];
  return docOk && (!pages.length || pages.includes(chunk.page));
}
function evaluateQuestions(chunks: LChunk[], questions: any[], cfg: { top_k: number; retrieval_method: string; rerank: boolean }) {
  const per: any[] = [];
  const sums = { precision_at_k: 0, recall_at_k: 0, mrr: 0, ndcg_at_k: 0, faithfulness: 0, answer_relevancy: 0, context_precision: 0, context_recall: 0 };
  let retrievalTotal = 0;
  for (const q of questions) {
    const t0 = performance.now();
    const hits = retrieve(chunks, q.question, Math.max(cfg.top_k, 10), cfg.retrieval_method, cfg.rerank);
    const retrieval_ms = performance.now() - t0;
    retrievalTotal += retrieval_ms;
    const totalRelevant = chunks.filter((c) => isRelevant(c, q)).length;
    const ranked = hits.map((h) => isRelevant(h.chunk, q));
    const m = retrievalMetrics(ranked, Math.max(1, totalRelevant), cfg.top_k);
    const topHits = hits.slice(0, cfg.top_k);
    const { answer } = extractiveAnswer(q.question, topHits);
    const contextText = topHits.map((h) => h.chunk.text).join(' ');
    const answerSents = splitSentences(answer.replace(/\[[^\]]+\]/g, ''));
    const faithfulness = answerSents.length
      ? answerSents.filter((s) => tokenOverlap(s, contextText) > 0.5).length / answerSents.length : 0;
    const row = {
      question: q.question, reference_answer: q.reference_answer || '', answer,
      provider: 'extractive-fallback', retrieval_ms: round(retrieval_ms, 2),
      ...m, sources: topHits.map(toSource),
      faithfulness: round(faithfulness),
      answer_relevancy: round(tokenOverlap(q.question, answer)),
      context_precision: m.precision_at_k, context_recall: m.recall_at_k,
    };
    per.push(row);
    (Object.keys(sums) as (keyof typeof sums)[]).forEach((k) => { sums[k] += (row as any)[k] || 0; });
  }
  const n = Math.max(1, questions.length);
  const metrics: Record<string, number> = {};
  (Object.keys(sums) as (keyof typeof sums)[]).forEach((k) => { metrics[k] = round(sums[k] / n); });
  metrics.question_count = questions.length;
  metrics.avg_retrieval_ms = round(retrievalTotal / n, 2);
  return { metrics, per_question: per };
}

/* ---------------- main router ---------------- */
export async function localApi(path: string, opts: { method?: string; body?: any; form?: FormData } = {}): Promise<any> {
  const [rawPath, queryString] = path.split('?');
  const query = new URLSearchParams(queryString || '');
  const method = (opts.method || (opts.body !== undefined || opts.form ? 'POST' : 'GET')).toUpperCase();
  const body = opts.body || {};
  const db = loadDb();
  const seg = rawPath.split('/').filter(Boolean); // ['api', ...]

  /* health (no auth) */
  if (rawPath === '/api/health') {
    return {
      status: 'ok', mode: 'browser-local',
      llm_configured: false, llm_provider: 'extractive-fallback', llm_model: 'extractive (browser)',
      embedding_backend: 'browser-tfidf', embedding_model: 'tf-idf (browser)', embedding_fallback: true,
      vector_backend: 'browser-local',
      models: { embedding: ['all-MiniLM-L6-v2', 'all-mpnet-base-v2', 'BAAI/bge-small-en-v1.5'], llm: [] },
      note: 'Browser-based mode: no server, no Gemini, no ChromaDB. Documents and answers stay in this browser.',
    };
  }

  /* auth */
  if (rawPath === '/api/auth/register' && method === 'POST') {
    const name = String(body.name || '').trim(), email = String(body.email || '').trim().toLowerCase(), password = String(body.password || '');
    if (!name || !email.includes('@') || password.length < 6) throw new LocalError('Name, a valid email and a password of at least 6 characters are required.', 422);
    if (db.users.some((u) => u.email === email)) throw new LocalError('An account with this email already exists in this browser. Log in instead.', 409);
    const salt = rand();
    const user: LUser = { id: nextId(db, 'user'), name, email, salt, passHash: await sha256(salt + password), created_at: now() };
    db.users.push(user);
    const token = rand(); db.sessions[token] = user.id; saveDb(db);
    return { access_token: token, token, token_type: 'bearer', user: publicUser(user) };
  }
  if (rawPath === '/api/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const user = db.users.find((u) => u.email === email);
    if (!user || user.passHash !== await sha256(user.salt + String(body.password || '')))
      throw new LocalError('Invalid email or password for this browser-local account.', 401);
    const token = rand(); db.sessions[token] = user.id; saveDb(db);
    return { access_token: token, token, token_type: 'bearer', user: publicUser(user) };
  }
  if (rawPath === '/api/auth/guest' && method === 'POST') {
    // Ephemeral guest: purge previous guest data, start completely fresh every time.
    const oldGuests = db.users.filter((u) => u.email.startsWith('guest')).map((u) => u.id);
    if (oldGuests.length) {
      db.documents = db.documents.filter((d) => !oldGuests.includes(d.user_id));
      db.conversations = db.conversations.filter((c) => !oldGuests.includes(c.user_id));
      db.experiments = db.experiments.filter((e) => !oldGuests.includes(e.user_id));
      db.datasets = db.datasets.filter((d) => !oldGuests.includes(d.user_id));
      db.users = db.users.filter((u) => !oldGuests.includes(u.id));
      for (const [tok, uid] of Object.entries(db.sessions)) if (oldGuests.includes(uid as number)) delete db.sessions[tok];
    }
    const salt = rand();
    const user: LUser = { id: nextId(db, 'user'), name: 'Guest', email: `guest-${rand()}@documind.local`, salt, passHash: await sha256(salt + rand()), created_at: now() };
    db.users.push(user);
    const token = rand(); db.sessions[token] = user.id; saveDb(db);
    return { access_token: token, token, token_type: 'bearer', user: publicUser(user), guest: true };
  }
  if (rawPath === '/api/auth/logout') {
    const tok = localStorage.getItem('documind-token') || '';
    delete db.sessions[tok]; saveDb(db);
    return { ok: true };
  }
  if (rawPath === '/api/auth/me') return { user: publicUser(currentUser(db)) };

  const user = currentUser(db);
  const uid = user.id;

  /* documents */
  if (rawPath === '/api/documents' && method === 'GET')
    return { documents: userDocs(db, uid).slice().reverse().map(docView) };

  if (rawPath === '/api/documents/upload' && method === 'POST') {
    if (!opts.form) throw new LocalError('No files were provided.', 422);
    const files = opts.form.getAll('files').filter((f): f is File => f instanceof File);
    const single = opts.form.get('file');
    if (single instanceof File) files.push(single);
    if (!files.length) throw new LocalError('No files were provided.', 422);
    const strategy = String(opts.form.get('chunking_strategy') || 'overlapping');
    const chunkSize = Number(opts.form.get('chunk_size') || 800);
    const chunkOverlap = Number(opts.form.get('chunk_overlap') || 120);
    const embeddingModel = String(opts.form.get('embedding_model') || 'all-MiniLM-L6-v2');
    const created: any[] = [];
    for (const file of files) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!['pdf', 'docx', 'txt'].includes(ext)) throw new LocalError(`"${file.name}" is not supported — upload PDF, DOCX or TXT.`, 422);
      if (file.size === 0) throw new LocalError(`"${file.name}" is empty.`, 422);
      if (file.size > MAX_FILE_BYTES) throw new LocalError(`"${file.name}" exceeds the 25 MB browser-local limit.`, 413);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const hash = await sha256(file.name + ':' + bytesToB64(bytes.slice(0, 65536)) + ':' + file.size);
      const dup = userDocs(db, uid).find((d) => d.hash === hash);
      if (dup) { created.push({ ...docView(dup), duplicate: true }); continue; }
      const t0 = performance.now();
      const doc: LDoc = {
        id: nextId(db, 'document'), user_id: uid, filename: file.name, file_type: ext,
        file_size: file.size, status: 'processing', progress: 40, error: null, page_count: 0,
        pages_text: [], chunks: [], hash, file_b64: bytesToB64(bytes),
        chunking_strategy: strategy, chunk_size: chunkSize, chunk_overlap: chunkOverlap,
        embedding_model: embeddingModel, processing_ms: null, created_at: now(),
      };
      try {
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        doc.pages_text = ext === 'pdf' ? await extractPdf(buf)
          : ext === 'docx' ? await extractDocx(buf)
          : pseudoPages(new TextDecoder().decode(bytes));
        doc.page_count = doc.pages_text.length;
        const totalChars = doc.pages_text.reduce((s, p) => s + p.trim().length, 0);
        if (!doc.page_count || totalChars === 0) {
          doc.status = 'failed'; doc.progress = 100;
          doc.error = 'No extractable text was found in this document.';
        } else if (ext === 'pdf' && totalChars / doc.page_count < 40) {
          doc.status = 'needs_ocr'; doc.progress = 100;
          doc.error = 'This looks like a scanned PDF — text extraction is insufficient and OCR is required. It was not indexed.';
        } else {
          doc.chunks = chunkPages(doc.pages_text, doc.filename, doc.id, { strategy, size: chunkSize, overlap: chunkOverlap });
          doc.status = doc.chunks.length ? 'indexed' : 'failed';
          doc.progress = 100;
          if (!doc.chunks.length) doc.error = 'Chunking produced no usable text.';
        }
      } catch (e: any) {
        doc.status = 'failed'; doc.progress = 100;
        doc.error = `Extraction failed: ${e?.message || 'corrupted or unsupported file'}`;
      }
      doc.processing_ms = round(performance.now() - t0, 1);
      db.documents.push(doc);
      try { saveDb(db); }
      catch (e) { db.documents = db.documents.filter((d) => d.id !== doc.id); throw e; }
      created.push(docView(doc));
    }
    return { documents: created };
  }

  if (seg[1] === 'documents' && seg[2]) {
    const doc = userDocs(db, uid).find((d) => String(d.id) === seg[2]);
    if (!doc) throw new LocalError('Document not found.', 404);
    if (method === 'GET' && seg.length === 3) return docView(doc);
    if (method === 'DELETE') {
      db.documents = db.documents.filter((d) => d.id !== doc.id); saveDb(db);
      return { ok: true };
    }
    if (method === 'POST' && seg[3] === 'reindex') {
      const t0 = performance.now();
      if (doc.status === 'needs_ocr') return docView(doc);
      doc.chunks = chunkPages(doc.pages_text, doc.filename, doc.id,
        { strategy: doc.chunking_strategy, size: doc.chunk_size, overlap: doc.chunk_overlap });
      doc.status = doc.chunks.length ? 'indexed' : 'failed';
      doc.progress = 100; doc.processing_ms = round(performance.now() - t0, 1);
      saveDb(db);
      return docView(doc);
    }
    if (method === 'GET' && seg[3] === 'chunks')
      return { chunks: doc.chunks.map((c) => ({ ...c, snippet: c.text.slice(0, 320) })) };
  }

  /* chat + conversations */
  if (rawPath === '/api/quiz/generate' && method === 'POST') {
    // Browser mode has no LLM: honest extractive fill-in-the-blank quiz from real sentences.
    const count = Math.max(1, Math.min(Number(body.count || 10), 30));
    const chunks = indexedChunks(db, uid, body.document_ids);
    if (!chunks.length) throw new LocalError('No indexed documents yet. Upload a PDF first, then generate a quiz.', 422);
    const pool: { sent: string; chunk: LChunk; words: string[] }[] = [];
    const terms: string[] = [];
    for (const chunk of chunks) for (const sent of splitSentences(chunk.text)) {
      const words = sent.match(/[A-Za-z][A-Za-z0-9\-]{4,}/g) || [];
      if (sent.length >= 60 && words.length) { pool.push({ sent, chunk, words }); terms.push(...words); }
    }
    pool.sort(() => Math.random() - 0.5);
    const questions: any[] = [];
    for (const { sent, chunk, words } of pool) {
      if (questions.length >= count) break;
      const answer = [...words].sort((a, b) => b.length - a.length)[0];
      const distractors: string[] = [];
      for (const term of [...terms].sort(() => Math.random() - 0.5)) {
        if (term.toLowerCase() !== answer.toLowerCase() && !distractors.includes(term)) distractors.push(term);
        if (distractors.length === 3) break;
      }
      if (distractors.length < 3) continue;
      const options = [...distractors, answer].sort(() => Math.random() - 0.5);
      questions.push({
        question: 'Fill in the blank: ' + sent.replace(answer, '_____'),
        options, correct_index: options.indexOf(answer),
        explanation: `The document says: ${sent} (Browser mode quiz is extractive; Gemini quiz needs the full backend version.)`,
        filename: chunk.filename, page: chunk.page,
      });
    }
    if (!questions.length) throw new LocalError('Could not build a quiz from these documents yet. Try a longer document.', 422);
    return { questions, count: questions.length, provider: 'extractive-fallback', model: 'extractive (browser)' };
  }

  if (rawPath === '/api/chat' && method === 'POST') {
    const question = String(body.question || '').trim();
    if (!question) throw new LocalError('Question is empty.', 422);
    const t0 = performance.now();
    const chunks = indexedChunks(db, uid, body.document_ids);
    const hits = retrieve(chunks, question, Number(body.top_k || 5), body.retrieval_method || 'dense', !!body.rerank);
    const retrieval_ms = round(performance.now() - t0, 2);
    const { answer, grounded } = extractiveAnswer(question, hits);
    const response_ms = round(performance.now() - t0, 2);
    let conv = db.conversations.find((c) => c.user_id === uid && String(c.id) === String(body.conversation_id));
    if (!conv) {
      conv = { id: nextId(db, 'conversation'), user_id: uid, title: question.slice(0, 80), messages: [], created_at: now(), updated_at: now() };
      db.conversations.push(conv);
    }
    conv.messages.push({ id: nextId(db, 'message'), role: 'user', content: question, sources: [], created_at: now() });
    const sources = grounded ? hits.map(toSource) : [];
    const msg: LMessage = {
      id: nextId(db, 'message'), role: 'assistant', content: answer,
      provider: 'extractive-fallback', model: 'extractive (browser)', grounded,
      sources, retrieval_ms, response_ms, created_at: now(),
    };
    conv.messages.push(msg); conv.updated_at = now();
    logEvent(db, uid, 'chat', retrieval_ms, response_ms);
    saveDb(db);
    return {
      conversation_id: conv.id, message_id: msg.id, answer,
      provider: 'extractive-fallback', model: 'extractive (browser)',
      grounded, sources, retrieval_ms, response_ms,
    };
  }
  if (rawPath === '/api/conversations' && method === 'GET')
    return {
      conversations: db.conversations.filter((c) => c.user_id === uid)
        .slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((c) => ({ id: c.id, title: c.title, created_at: c.created_at, message_count: c.messages.length })),
    };
  if (seg[1] === 'conversations' && seg[2]) {
    const conv = db.conversations.find((c) => c.user_id === uid && String(c.id) === seg[2]);
    if (!conv) throw new LocalError('Conversation not found.', 404);
    if (method === 'DELETE') { db.conversations = db.conversations.filter((c) => c.id !== conv.id); saveDb(db); return { ok: true }; }
    return { id: conv.id, title: conv.title, created_at: conv.created_at, messages: conv.messages };
  }

  /* search */
  if (rawPath === '/api/search' && method === 'POST') {
    const t0 = performance.now();
    let chunks = indexedChunks(db, uid, body.document_ids);
    if (body.page) chunks = chunks.filter((c) => c.page === Number(body.page));
    const hits = retrieve(chunks, String(body.query || ''), Number(body.top_k || 5), body.retrieval_method || 'dense', !!body.rerank);
    const retrieval_ms = round(performance.now() - t0, 2);
    logEvent(db, uid, 'search', retrieval_ms, retrieval_ms); saveDb(db);
    return { query: body.query, retrieval_ms, retrieval_method: body.retrieval_method || 'dense', results: hits.map(toSource) };
  }

  /* research */
  if (rawPath === '/api/research/summary' || rawPath === '/api/research/extract-findings') {
    const doc = userDocs(db, uid).find((d) => String(d.id) === String(body.document_id));
    if (!doc) throw new LocalError('Document not found.', 404);
    if (doc.status !== 'indexed') throw new LocalError(`Document is not indexed (status: ${doc.status}).`, 422);
    const kind = rawPath.endsWith('extract-findings') ? 'key_findings' : String(body.kind || 'summary');
    const r = researchContent(doc, kind);
    logEvent(db, uid, 'research', null, null); saveDb(db);
    return { document_id: doc.id, filename: doc.filename, kind, ...r, provider: 'extractive-fallback', model: 'extractive (browser)' };
  }
  if (rawPath === '/api/research/compare') {
    const ids: any[] = body.document_ids || [];
    const docs = ids.map((id) => userDocs(db, uid).find((d) => String(d.id) === String(id)));
    if (docs.length !== 2 || docs.some((d) => !d)) throw new LocalError('Choose two of your documents to compare.', 422);
    const aspects: [string, string][] = [
      ['Objectives', 'objectives'], ['Methodology', 'methodology'], ['Key findings', 'key_findings'],
      ['Limitations', 'limitations'], ['Conclusions', 'conclusions'],
    ];
    const rows = aspects.map(([aspect, kind]) => ({
      aspect,
      documents: docs.map((doc) => {
        const found = keySentences(doc!, KIND_KEYWORDS[kind], 3);
        return {
          document_id: doc!.id, filename: doc!.filename,
          text: found.length ? found.map((s) => `- ${s.sent} [${doc!.filename} p.${s.page}]`).join('\n')
            : 'No explicit statements found by extractive search.',
          pages: [...new Set(found.map((s) => s.page))],
        };
      }),
    }));
    logEvent(db, uid, 'research', null, null); saveDb(db);
    return { rows, provider: 'extractive-fallback', model: 'extractive (browser)' };
  }

  /* analytics */
  if (rawPath === '/api/analytics/overview') {
    const docs = userDocs(db, uid);
    const convs = db.conversations.filter((c) => c.user_id === uid);
    const status_counts: Record<string, number> = {};
    docs.forEach((d) => { status_counts[d.status] = (status_counts[d.status] || 0) + 1; });
    return {
      total_documents: docs.length,
      indexed_documents: docs.filter((d) => d.status === 'indexed').length,
      total_chunks: docs.reduce((s, d) => s + d.chunks.length, 0),
      questions_asked: convs.reduce((s, c) => s + c.messages.filter((m) => m.role === 'user').length, 0),
      conversations: convs.length,
      storage_bytes: docs.reduce((s, d) => s + d.file_size, 0),
      status_counts,
      recent_documents: docs.slice().reverse().slice(0, 5).map(docView),
      recent_conversations: convs.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5)
        .map((c) => ({ id: c.id, title: c.title, created_at: c.created_at, message_count: c.messages.length })),
    };
  }
  if (rawPath === '/api/analytics/performance') {
    const events = db.events.filter((e) => e.user_id === uid);
    const avg = (vals: (number | null)[]) => {
      const v = vals.filter((x): x is number => x != null);
      return v.length ? round(v.reduce((s, x) => s + x, 0) / v.length, 2) : null;
    };
    const perDay: { date: string; count: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      perDay.push({ date: key, count: events.filter((e) => e.kind === 'chat' && e.created_at.slice(0, 10) === key).length });
    }
    const docs = userDocs(db, uid);
    return {
      avg_retrieval_ms: avg(events.map((e) => e.retrieval_ms)),
      avg_response_ms: avg(events.map((e) => e.response_ms)),
      avg_processing_ms: avg(docs.map((d) => d.processing_ms)),
      questions_per_day: perDay,
      model_usage: events.length ? [{ model: 'extractive (browser)', count: events.filter((e) => e.kind === 'chat').length }] : [],
    };
  }

  /* settings */
  if (rawPath === '/api/settings' && method === 'GET') return settingsView(db, uid);
  if (rawPath === '/api/settings' && method === 'PUT') {
    db.settings[String(uid)] = { ...(db.settings[String(uid)] || {}), ...body };
    saveDb(db);
    return settingsView(db, uid);
  }

  /* evaluation */
  if (rawPath === '/api/evaluation/datasets' && method === 'GET')
    return {
      datasets: db.datasets.filter((d) => d.user_id === uid).slice().reverse()
        .map((d) => ({ id: d.id, name: d.name, is_synthetic: d.is_synthetic, question_count: d.questions.length, created_at: d.created_at })),
    };
  if (rawPath === '/api/evaluation/dataset/sample' && method === 'POST') {
    const existing = db.datasets.find((d) => d.user_id === uid && d.is_synthetic);
    if (existing) return { id: existing.id, name: existing.name, is_synthetic: true, question_count: existing.questions.length, created_at: existing.created_at, questions: existing.questions };
    const ds: LDataset = {
      id: nextId(db, 'dataset'), user_id: uid, name: 'Sample evaluation dataset (synthetic)',
      is_synthetic: true, questions: SAMPLE_QUESTIONS, created_at: now(),
    };
    db.datasets.push(ds); saveDb(db);
    return { id: ds.id, name: ds.name, is_synthetic: true, question_count: ds.questions.length, created_at: ds.created_at, questions: ds.questions };
  }
  if (rawPath === '/api/evaluation/dataset' && method === 'POST') {
    const questions = Array.isArray(body.questions) ? body.questions : [];
    if (!questions.length || questions.some((q: any) => !q.question))
      throw new LocalError('Dataset needs at least one question with a "question" field.', 422);
    const ds: LDataset = {
      id: nextId(db, 'dataset'), user_id: uid, name: String(body.name || 'My evaluation dataset'),
      is_synthetic: false, questions, created_at: now(),
    };
    db.datasets.push(ds); saveDb(db);
    return { id: ds.id, name: ds.name, is_synthetic: false, question_count: questions.length, created_at: ds.created_at };
  }
  if (rawPath === '/api/evaluation/run' && method === 'POST') {
    const ds = db.datasets.find((d) => d.user_id === uid && String(d.id) === String(body.dataset_id));
    if (!ds) throw new LocalError('Evaluation dataset not found.', 404);
    const chunks = indexedChunks(db, uid, null);
    const { metrics, per_question } = evaluateQuestions(chunks, ds.questions, {
      top_k: Number(body.top_k || 5), retrieval_method: body.retrieval_method || 'dense', rerank: !!body.rerank,
    });
    logEvent(db, uid, 'evaluation', metrics.avg_retrieval_ms, null); saveDb(db);
    return { id: nextId(db, 'evaluation'), dataset_id: ds.id, dataset_name: ds.name, metrics, per_question, created_at: now() };
  }
  if (rawPath === '/api/evaluation/results') return { results: [] };

  /* experiments */
  if (rawPath === '/api/experiments' && method === 'GET')
    return {
      experiments: db.experiments.filter((e) => e.user_id === uid).slice().reverse().map((e) => ({
        id: e.id, name: e.name, dataset_id: e.dataset_id, dataset_name: e.dataset_name,
        configuration_count: e.configurations.length, configurations: e.configurations,
        results: e.results, created_at: e.created_at,
      })),
    };
  if (rawPath === '/api/experiments/run' && method === 'POST') {
    const ds = db.datasets.find((d) => d.user_id === uid && String(d.id) === String(body.dataset_id));
    if (!ds) throw new LocalError('Evaluation dataset not found. Import or create one first.', 404);
    const configs: any[] = Array.isArray(body.configurations) ? body.configurations : [];
    if (!configs.length) throw new LocalError('Add at least one configuration.', 422);
    const settings = settingsView(db, uid);
    const results = configs.map((cfg) => {
      const t0 = performance.now();
      // Re-chunk from stored page text per configuration (same dataset for all).
      const chunks = userDocs(db, uid).filter((d) => d.status === 'indexed').flatMap((d) =>
        chunkPages(d.pages_text, d.filename, d.id, {
          strategy: cfg.chunking_strategy || 'overlapping',
          size: Number(cfg.chunk_size || settings.chunk_size || 800),
          overlap: Number(cfg.chunk_overlap ?? settings.chunk_overlap ?? 120),
        }));
      const { metrics } = evaluateQuestions(chunks, ds.questions, {
        top_k: Number(cfg.top_k || 5), retrieval_method: cfg.retrieval_method || 'dense', rerank: !!cfg.rerank,
      });
      return {
        config: cfg, configuration: cfg, metrics,
        latency_ms: round(performance.now() - t0, 1),
        note: 'Browser-local TF-IDF engine for every configuration; embedding_model is a label only here (no transformer runs in the browser).',
      };
    });
    const exp: LExperiment = {
      id: nextId(db, 'experiment'), user_id: uid, name: String(body.name || 'Experiment'),
      dataset_id: ds.id, dataset_name: ds.name, configurations: configs, results, created_at: now(),
    };
    db.experiments.push(exp);
    logEvent(db, uid, 'experiment', null, null); saveDb(db);
    return { id: exp.id, name: exp.name, dataset_id: ds.id, dataset_name: ds.name, status: 'completed', results, created_at: exp.created_at };
  }
  if (seg[1] === 'experiments' && seg[2]) {
    const exp = db.experiments.find((e) => e.user_id === uid && String(e.id) === seg[2]);
    if (!exp) throw new LocalError('Experiment not found.', 404);
    return { id: exp.id, name: exp.name, dataset_id: exp.dataset_id, dataset_name: exp.dataset_name, results: exp.results, created_at: exp.created_at };
  }

  throw new LocalError(`Unknown endpoint in browser-local mode: ${method} ${rawPath}`, 404);
}

export async function localApiBlob(path: string): Promise<Blob> {
  const [rawPath, queryString] = path.split('?');
  const query = new URLSearchParams(queryString || '');
  const db = loadDb();
  const user = currentUser(db);
  const seg = rawPath.split('/').filter(Boolean);

  if (seg[1] === 'documents' && seg[3] === 'file') {
    const doc = userDocs(db, user.id).find((d) => String(d.id) === seg[2]);
    if (!doc) throw new LocalError('Document not found.', 404);
    if (!doc.file_b64) throw new LocalError('Original file is not stored in this browser.', 404);
    const mime = doc.file_type === 'pdf' ? 'application/pdf' : doc.file_type === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain';
    return new Blob([b64ToBytes(doc.file_b64) as BlobPart], { type: mime });
  }
  if (seg[1] === 'experiments' && seg[3] === 'export') {
    const exp = db.experiments.find((e) => e.user_id === user.id && String(e.id) === seg[2]);
    if (!exp) throw new LocalError('Experiment not found.', 404);
    if ((query.get('format') || 'csv') === 'json')
      return new Blob([JSON.stringify(exp, null, 2)], { type: 'application/json' });
    const metricKeys = [...new Set(exp.results.flatMap((r) => Object.keys(r.metrics || {})))];
    const header = ['configuration', ...metricKeys, 'latency_ms'];
    const rows = exp.results.map((r) => [
      JSON.stringify(r.config).replace(/,/g, ';'),
      ...metricKeys.map((k) => r.metrics?.[k] ?? ''),
      r.latency_ms ?? '',
    ]);
    const csv = [header, ...rows].map((r) => r.join(',')).join('\n');
    return new Blob([csv], { type: 'text/csv' });
  }
  throw new LocalError(`Unknown file endpoint in browser-local mode: ${rawPath}`, 404);
}

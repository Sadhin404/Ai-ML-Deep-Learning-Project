import hashlib, json, re, time
from collections import Counter
from . import db as dbmod
from .chunking import chunk_pages
from .config import get_settings
from .embeddings import get_embedder
from .extraction import extract, ExtractionError
from .retrieval import rank_records, RERANK_METHOD_NAME
from .textutil import split_sentences, tokens
from .vectorstore import get_vector_store

def log_usage(db, user_id, event_type, model=None, provider=None,
              retrieval_ms=None, response_ms=None, processing_ms=None, token_count=None):
    db.add(dbmod.UsageEvent(user_id=user_id, event_type=event_type, model=model,
                            provider=provider, retrieval_ms=retrieval_ms,
                            response_ms=response_ms, processing_ms=processing_ms,
                            token_count=token_count))
    db.commit()

def process_document(db, doc: dbmod.Document, data: bytes):
    """Extract -> chunk -> embed -> store. Updates status/progress honestly."""
    started = time.perf_counter()
    doc.status = "processing"; doc.progress = 10; doc.error = None; db.commit()
    try:
        pages, meta = extract(doc.file_type, data)
    except ExtractionError as e:
        doc.status = "failed"; doc.progress = 0; doc.error = str(e)
        doc.processing_ms = (time.perf_counter() - started) * 1000; db.commit()
        return doc
    doc.page_count = len(pages)
    doc.pages_json = json.dumps(pages)
    doc.metadata_json = json.dumps(meta)
    total_chars = sum(len(p["text"].strip()) for p in pages)
    avg_chars = total_chars / max(1, len(pages))
    if total_chars == 0:
        doc.status = "failed"; doc.progress = 0
        doc.error = "No extractable text found (empty document)."
        doc.processing_ms = (time.perf_counter() - started) * 1000; db.commit()
        return doc
    if doc.file_type == "pdf" and avg_chars < 40:
        doc.status = "needs_ocr"; doc.progress = 0; doc.chunk_count = 0
        doc.error = (f"Only ~{avg_chars:.0f} extractable characters per page — this looks like a "
                     "scanned PDF. OCR is required before it can be indexed.")
        doc.processing_ms = (time.perf_counter() - started) * 1000; db.commit()
        return doc
    doc.progress = 40; db.commit()
    embedder = get_embedder(doc.embedding_model or get_settings().embedding_model)
    chunks = chunk_pages(pages, doc.chunking_strategy, doc.chunk_size, doc.chunk_overlap, embedder)
    if not chunks:
        doc.status = "failed"; doc.progress = 0; doc.error = "No chunks produced from extracted text."
        doc.processing_ms = (time.perf_counter() - started) * 1000; db.commit()
        return doc
    doc.progress = 65; db.commit()
    vectors = embedder.embed([c["text"] for c in chunks])
    # replace existing chunks/vectors (reindex-safe, duplicate-safe)
    store = get_vector_store()
    store.delete_document(doc.user_id, doc.id)
    db.query(dbmod.DocumentChunk).filter_by(document_id=doc.id).delete()
    records = []
    for chunk, vector in zip(chunks, vectors):
        chunk_id = f"doc{doc.id}-chunk{chunk['chunk_index']}"
        db.add(dbmod.DocumentChunk(id=chunk_id, document_id=doc.id, user_id=doc.user_id,
                                   filename=doc.filename, page=chunk["page"],
                                   chunk_index=chunk["chunk_index"], text=chunk["text"],
                                   embedding_model=embedder.model_id))
        records.append({"id": chunk_id, "user_id": doc.user_id, "document_id": doc.id,
                        "filename": doc.filename, "page": chunk["page"],
                        "chunk_index": chunk["chunk_index"], "text": chunk["text"],
                        "embedding_model": embedder.model_id, "vector": vector})
    store.upsert(records)
    doc.embedding_backend = embedder.backend
    doc.chunk_count = len(chunks)
    doc.status = "indexed"; doc.progress = 100
    doc.processing_ms = (time.perf_counter() - started) * 1000
    db.commit()
    log_usage(db, doc.user_id, "upload", model=embedder.model_id,
              provider=embedder.backend, processing_ms=doc.processing_ms)
    return doc


# Bangla/Banglish + common misspellings -> English retrieval keywords, so a
# Banglish question can still find the right English document passages.
_QUERY_EXPANSIONS = {
    "mathodology": "methodology method dataset model training architecture approach",
    "methodology": "method dataset model training architecture approach implementation",
    "poddhoti": "methodology method approach", "folafol": "results accuracy performance findings",
    "result": "accuracy performance findings evaluation", "dataset": "data images samples classes",
    "model": "architecture network training", "accuracy": "performance results percent",
    "shesh": "conclusion", "uposonghar": "conclusion", "shuru": "introduction background",
    "bhumika": "introduction background objective", "uddesho": "objective aim purpose",
    "shomossha": "problem limitation challenge", "shimaboddhota": "limitation future work",
    "bhabishot": "future work", "tulona": "comparison compare versus",
    "saransho": "summary abstract overview", "summary": "abstract overview conclusion",
    "explain": "description overview", "bujhao": "description overview",
    "কীভাবে": "method approach", "পদ্ধতি": "methodology method", "ফলাফল": "results accuracy",
    "সারাংশ": "summary abstract", "উপসংহার": "conclusion", "ভূমিকা": "introduction",
}

def expand_query(query: str) -> str:
    words = set(re.findall(r"[A-Za-z\u0980-\u09ff]+", (query or "").lower()))
    extra = [v for k, v in _QUERY_EXPANSIONS.items() if k in words]
    return (query + " " + " ".join(extra)).strip() if extra else query

def retrieve(user_id, query, top_k=5, document_ids=None, page=None,
             method="dense", rerank=False, embedding_model=None):
    """Returns (results, retrieval_ms). Results carry full source metadata."""
    started = time.perf_counter()
    embedder = get_embedder(embedding_model or get_settings().embedding_model)
    query = expand_query(query)
    qvec = embedder.embed_one(query)
    store = get_vector_store()
    records = store.list_records(user_id, document_ids=document_ids, page=page)
    # compatibility: only compare vectors of the same dimension
    records = [r for r in records if len(r.get("vector", [])) == len(qvec)]
    results = rank_records(query, qvec, records, top_k=top_k, method=method, rerank=rerank)
    return results, (time.perf_counter() - started) * 1000

def snippet(text, limit=320):
    text = re.sub(r"\s+", " ", text or "").strip()
    return text[:limit] + ("…" if len(text) > limit else "")

def source_dict(rec):
    return {"document_id": rec["document_id"], "filename": rec["filename"],
            "page": rec["page"], "chunk_id": rec["id"], "chunk_index": rec["chunk_index"],
            "snippet": snippet(rec["text"]), "score": rec["score"]}

# ---------- Research extraction (extractive, page-referenced) ----------
ASPECT_KEYWORDS = {
    "objectives": ["objective", "aim", "goal", "purpose", "propose", "this study", "this paper", "we present"],
    "methodology": ["method", "dataset", "model", "architecture", "training", "experiment setup",
                    "approach", "algorithm", "framework", "implementation", "preprocessing"],
    "key_findings": ["result", "accuracy", "achieved", "outperform", "finding", "improved",
                     "performance", "f1", "precision", "recall"],
    "limitations": ["limitation", "however", "drawback", "challenge", "constraint", "future work", "fails"],
    "research_gaps": ["gap", "future work", "remains", "unexplored", "limited research", "further research"],
    "conclusions": ["conclusion", "conclude", "in summary", "overall", "demonstrates", "shows that"],
}

def _doc_sentences(doc):
    out = []
    for p in doc.pages:
        for sent in split_sentences(p["text"]):
            out.append((sent, p["page"]))
    return out

def extract_aspect(doc, aspect, max_sentences=6):
    keywords = ASPECT_KEYWORDS.get(aspect, [])
    scored = []
    for sent, page in _doc_sentences(doc):
        low = sent.lower()
        score = sum(2 if kw in low else 0 for kw in keywords)
        if score: scored.append((score, sent, page))
    scored.sort(key=lambda x: x[0], reverse=True)
    picked, seen = [], set()
    for score, sent, page in scored:
        if sent[:70].lower() in seen: continue
        seen.add(sent[:70].lower()); picked.append((sent, page))
        if len(picked) >= max_sentences: break
    return picked

def extract_summary(doc, max_sentences=8):
    sentences = _doc_sentences(doc)
    if not sentences: return []
    freq = Counter()
    for sent, _ in sentences: freq.update(set(tokens(sent)))
    scored = []
    for i, (sent, page) in enumerate(sentences):
        score = sum(freq[t] for t in set(tokens(sent))) / max(1, len(tokens(sent)))
        if i < 5: score *= 1.3  # lead bias (abstract/intro)
        scored.append((score, i, sent, page))
    top = sorted(scored, key=lambda x: x[0], reverse=True)[:max_sentences]
    top.sort(key=lambda x: x[1])  # restore document order
    return [(sent, page) for _, _, sent, page in top]

def format_cited(doc, picked):
    return "\n".join(f"- {sent} [{doc.filename} p.{page}]" for sent, page in picked)

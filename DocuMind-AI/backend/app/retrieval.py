"""Dense / hybrid (dense+BM25) retrieval with optional lexical reranking.
Reranker is a lexical cross-encoder-STYLE scorer (term coverage + phrase
match), labeled as such in responses — not a neural cross-encoder."""
import math
from collections import Counter
from .textutil import tokens, cosine

def bm25_scores(query: str, docs_texts, k1=1.5, b=0.75):
    q = tokens(query)
    if not q or not docs_texts: return [0.0] * len(docs_texts)
    doc_tokens = [tokens(t) for t in docs_texts]
    avg_len = sum(len(d) for d in doc_tokens) / max(1, len(doc_tokens)) or 1
    df = Counter()
    for d in doc_tokens:
        for t in set(d): df[t] += 1
    n = len(doc_tokens)
    scores = []
    for d in doc_tokens:
        tf = Counter(d); score = 0.0
        for term in q:
            if term not in tf: continue
            idf = math.log(1 + (n - df[term] + 0.5) / (df[term] + 0.5))
            denom = tf[term] + k1 * (1 - b + b * len(d) / avg_len)
            score += idf * (tf[term] * (k1 + 1)) / denom
        scores.append(score)
    return scores

def lexical_rerank_score(query: str, text: str) -> float:
    q_tokens = set(tokens(query)); t_tokens = set(tokens(text))
    if not q_tokens: return 0.0
    coverage = len(q_tokens & t_tokens) / len(q_tokens)
    phrase = 1.0 if query.strip().lower() in text.lower() and len(query.strip()) > 8 else 0.0
    return min(1.0, 0.8 * coverage + 0.2 * phrase)

def rank_records(query, query_vector, records, top_k=5, method="dense", rerank=False):
    """records: chunk dicts with vector/text/metadata. Returns scored copies."""
    if not records: return []
    dense = [max(0.0, cosine(query_vector, r["vector"])) for r in records]
    if method == "hybrid":
        bm = bm25_scores(query, [r["text"] for r in records])
        bm_max = max(bm) or 1.0
        base = [0.7 * d + 0.3 * (s / bm_max) for d, s in zip(dense, bm)]
    else:
        base = dense
    scored = []
    for rec, score, d in zip(records, base, dense):
        final = score
        if rerank:
            final = 0.6 * score + 0.4 * lexical_rerank_score(query, rec["text"])
        scored.append({**rec, "score": round(float(final), 6), "dense_score": round(float(d), 6)})
    scored.sort(key=lambda r: r["score"], reverse=True)
    return scored[:top_k]

RERANK_METHOD_NAME = "lexical-cross-encoder-style"
RELEVANCE_THRESHOLD = 0.07

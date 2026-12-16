"""Retrieval + answer-quality metrics, computed from actual data only."""
import math
from .textutil import split_sentences, tokens, token_overlap_ratio

def _is_relevant(result, expected_document_id, expected_pages, expected_name=""):
    doc_ok = True
    if expected_document_id is not None:
        doc_ok = result.get("document_id") == expected_document_id
    elif expected_name:
        doc_ok = result.get("filename") == expected_name
    if not doc_ok: return False
    if expected_pages:
        return result.get("page") in expected_pages
    return True

def retrieval_metrics(results, expected_document_id=None, expected_pages=None,
                      expected_name="", total_relevant=None):
    """results: ranked chunk dicts. total_relevant defaults to len(expected_pages) or 1."""
    expected_pages = expected_pages or []
    if total_relevant is None:
        total_relevant = len(expected_pages) if expected_pages else 1
    rel = [1 if _is_relevant(r, expected_document_id, expected_pages, expected_name) else 0
           for r in results]
    k = len(results)
    hits = sum(rel)
    precision = hits / k if k else 0.0
    recall = min(1.0, hits / total_relevant) if total_relevant else 0.0
    mrr = 0.0
    for i, r in enumerate(rel):
        if r: mrr = 1.0 / (i + 1); break
    dcg = sum(r / math.log2(i + 2) for i, r in enumerate(rel))
    ideal = [1] * min(total_relevant, k)
    idcg = sum(r / math.log2(i + 2) for i, r in enumerate(ideal))
    ndcg = dcg / idcg if idcg else 0.0
    return {"precision_at_k": round(precision, 4), "recall_at_k": round(recall, 4),
            "mrr": round(mrr, 4), "ndcg_at_k": round(ndcg, 4), "hits": hits, "k": k}

def answer_metrics(question, answer, context_texts, reference_answer=""):
    context = " ".join(context_texts)
    sentences = split_sentences(answer)
    if sentences:
        supported = sum(1 for s in sentences if token_overlap_ratio(s, context) >= 0.5)
        faithfulness = supported / len(sentences)
    else:
        faithfulness = 0.0
    relevancy = token_overlap_ratio(question, answer) if answer else 0.0
    # context precision: fraction of retrieved chunks sharing terms with reference/question
    ref = reference_answer or question
    if context_texts:
        useful = sum(1 for c in context_texts if token_overlap_ratio(ref, c) >= 0.2)
        ctx_precision = useful / len(context_texts)
    else:
        ctx_precision = 0.0
    ctx_recall = token_overlap_ratio(reference_answer, context) if reference_answer else 0.0
    return {"faithfulness": round(faithfulness, 4),
            "answer_relevancy": round(relevancy, 4),
            "context_precision": round(ctx_precision, 4),
            "context_recall": round(ctx_recall, 4)}

def average_metrics(rows, keys):
    if not rows: return {k: 0.0 for k in keys}
    return {k: round(sum(r.get(k, 0) for r in rows) / len(rows), 4) for k in keys}

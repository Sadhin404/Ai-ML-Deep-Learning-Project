"""Chunking strategies. Input: pages [{page, text}]. Output chunk dicts that
always retain page metadata. Chunks never cross page boundaries."""
import re
from .textutil import split_sentences, cosine

def _clean(text):
    return re.sub(r"[ \t]+", " ", (text or "")).strip()

def _snap_end(text, start, end):
    """Snap chunk end back to a sentence/word boundary when reasonable."""
    if end >= len(text): return len(text)
    window = text[start:end]
    for sep in (". ", "! ", "? ", "\n", " "):
        idx = window.rfind(sep)
        if idx > len(window) * 0.5:
            return start + idx + len(sep.strip() or sep)
    return end

def _fixed_page(text, size):
    return [text[i:i+size] for i in range(0, len(text), size)]

def _overlapping_page(text, size, overlap):
    chunks, start = [], 0
    step = max(1, size - overlap)
    while start < len(text):
        end = _snap_end(text, start, min(len(text), start + size))
        piece = text[start:end].strip()
        if piece: chunks.append(piece)
        if end >= len(text): break
        start = max(start + 1, end - overlap) if overlap else end
        # guarantee progress
        if start <= (end - size): start = end
    return chunks

def _semantic_page(text, size, embedder):
    sentences = split_sentences(text)
    if not sentences:
        return _overlapping_page(text, size, 0)
    vecs = embedder.embed(sentences) if embedder else None
    chunks, current, current_len = [], [], 0
    for i, sent in enumerate(sentences):
        drop = False
        if vecs and current and i > 0:
            drop = cosine(vecs[i-1], vecs[i]) < 0.12
        if current and (current_len + len(sent) > size or (drop and current_len > size // 3)):
            chunks.append(" ".join(current)); current, current_len = [], 0
        current.append(sent); current_len += len(sent) + 1
    if current: chunks.append(" ".join(current))
    # hard-split any oversized chunk
    out = []
    for c in chunks:
        out.extend(_overlapping_page(c, size, 0) if len(c) > size * 1.5 else [c])
    return out

def chunk_pages(pages, strategy="overlapping", chunk_size=900, chunk_overlap=150, embedder=None):
    chunk_size = max(100, int(chunk_size))
    chunk_overlap = max(0, min(int(chunk_overlap), chunk_size - 1))
    chunks, index = [], 0
    for p in pages:
        text = _clean(p.get("text", ""))
        if not text: continue
        if strategy == "fixed":
            pieces = _fixed_page(text, chunk_size)
        elif strategy == "semantic":
            pieces = _semantic_page(text, chunk_size, embedder)
        else:
            pieces = _overlapping_page(text, chunk_size, chunk_overlap)
        for piece in pieces:
            piece = piece.strip()
            if len(piece) < 20: continue
            chunks.append({"page": int(p["page"]), "chunk_index": index, "text": piece})
            index += 1
    return chunks

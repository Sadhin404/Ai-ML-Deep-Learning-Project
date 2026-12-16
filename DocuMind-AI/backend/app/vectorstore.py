"""Vector store abstraction.

ChromaVectorStore is used when chromadb is importable (requirements-ml.txt).
Otherwise PersistentJSONVectorStore: a JSON file under DATA_DIR with cosine
search, metadata filtering, delete-by-document and stable chunk ids.
Records: {id, user_id, document_id, filename, page, chunk_index, text,
          embedding_model, vector}
"""
import json, threading
from pathlib import Path
from .config import get_settings
from .textutil import cosine

try:
    import chromadb  # type: ignore
    _CHROMA_AVAILABLE = True
except Exception:
    chromadb = None
    _CHROMA_AVAILABLE = False

def _matches(rec, user_id, document_ids=None, page=None):
    if rec["user_id"] != user_id: return False
    if document_ids and rec["document_id"] not in document_ids: return False
    if page is not None and rec["page"] != page: return False
    return True

class PersistentJSONVectorStore:
    backend = "json-fallback"
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        self._records = {}
        if self.path.exists():
            try:
                for rec in json.loads(self.path.read_text()):
                    self._records[rec["id"]] = rec
            except Exception:
                self._records = {}
    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(list(self._records.values())))
        tmp.replace(self.path)
    def upsert(self, records):
        with self._lock:
            for r in records: self._records[r["id"]] = r
            self._save()
    def delete_document(self, user_id, document_id):
        with self._lock:
            ids = [i for i, r in self._records.items()
                   if r["user_id"] == user_id and r["document_id"] == document_id]
            for i in ids: del self._records[i]
            self._save()
            return len(ids)
    def list_records(self, user_id, document_ids=None, page=None):
        with self._lock:
            return [dict(r) for r in self._records.values()
                    if _matches(r, user_id, document_ids, page)]
    def query(self, user_id, vector, top_k=5, document_ids=None, page=None):
        scored = []
        for r in self.list_records(user_id, document_ids, page):
            scored.append({**r, "score": cosine(vector, r["vector"])})
        scored.sort(key=lambda r: r["score"], reverse=True)
        return scored[:top_k]
    def count(self, user_id=None):
        with self._lock:
            if user_id is None: return len(self._records)
            return sum(1 for r in self._records.values() if r["user_id"] == user_id)

class ChromaVectorStore:
    backend = "chromadb"
    def __init__(self, path: Path):
        Path(path).mkdir(parents=True, exist_ok=True)
        self._client = chromadb.PersistentClient(path=str(path))
        self._col = self._client.get_or_create_collection("documind_chunks")
    @staticmethod
    def _meta(r):
        return {"user_id": r["user_id"], "document_id": r["document_id"],
                "filename": r["filename"], "page": r["page"],
                "chunk_index": r["chunk_index"], "embedding_model": r["embedding_model"]}
    def upsert(self, records):
        if not records: return
        self._col.upsert(ids=[r["id"] for r in records],
                         embeddings=[r["vector"] for r in records],
                         documents=[r["text"] for r in records],
                         metadatas=[self._meta(r) for r in records])
    def delete_document(self, user_id, document_id):
        got = self._col.get(where={"$and": [{"user_id": user_id}, {"document_id": document_id}]})
        ids = got.get("ids") or []
        if ids: self._col.delete(ids=ids)
        return len(ids)
    def list_records(self, user_id, document_ids=None, page=None):
        where = {"user_id": user_id}
        got = self._col.get(where=where, include=["embeddings", "documents", "metadatas"])
        out = []
        for i, cid in enumerate(got.get("ids") or []):
            m = got["metadatas"][i]
            rec = {"id": cid, "user_id": m["user_id"], "document_id": m["document_id"],
                   "filename": m["filename"], "page": m["page"],
                   "chunk_index": m["chunk_index"], "text": got["documents"][i],
                   "embedding_model": m.get("embedding_model", ""),
                   "vector": list(got["embeddings"][i])}
            if _matches(rec, user_id, document_ids, page): out.append(rec)
        return out
    def query(self, user_id, vector, top_k=5, document_ids=None, page=None):
        scored = [{**r, "score": cosine(vector, r["vector"])}
                  for r in self.list_records(user_id, document_ids, page)]
        scored.sort(key=lambda r: r["score"], reverse=True)
        return scored[:top_k]
    def count(self, user_id=None):
        if user_id is None: return self._col.count()
        return len(self._col.get(where={"user_id": user_id}).get("ids") or [])

_store = None
def get_vector_store():
    global _store
    if _store is None:
        data = get_settings().data_dir
        data.mkdir(parents=True, exist_ok=True)
        if _CHROMA_AVAILABLE:
            try: _store = ChromaVectorStore(data / "chroma")
            except Exception: _store = PersistentJSONVectorStore(data / "vectorstore.json")
        else:
            _store = PersistentJSONVectorStore(data / "vectorstore.json")
    return _store

def vector_backend_name() -> str:
    return get_vector_store().backend

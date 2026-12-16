import io
import pytest
from docx import Document as DocxDocument
from tests.conftest import SAMPLE_PAGES, make_pdf

from app.chunking import chunk_pages
from app.embeddings import HashingEmbedder, get_embedder
from app.metrics import retrieval_metrics
from app.vectorstore import PersistentJSONVectorStore

def upload_pdf(client, auth, name="breast_ultrasound_thesis.pdf"):
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("files", (name, make_pdf(SAMPLE_PAGES), "application/pdf"))])
    assert r.status_code == 200, r.text
    return r.json()["documents"][0]

# ---------- auth & isolation ----------
def test_auth_flow(client):
    r = client.post("/api/auth/register", json={"email": "flow@example.com", "password": "secret123"})
    assert r.status_code == 201
    token = r.json()["token"]
    r = client.post("/api/auth/register", json={"email": "flow@example.com", "password": "secret123"})
    assert r.status_code == 409
    r = client.post("/api/auth/login", json={"email": "flow@example.com", "password": "wrong-pass"})
    assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": "flow@example.com", "password": "secret123"})
    assert r.status_code == 200
    h = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/auth/me", headers=h).json()["user"]["email"] == "flow@example.com"
    assert client.post("/api/auth/logout", headers=h).status_code == 200
    assert client.get("/api/documents").status_code == 401
    assert client.get("/api/documents", headers={"Authorization": "Bearer garbage"}).status_code == 401

def test_user_isolation(client, auth):
    doc = upload_pdf(client, auth)
    r = client.post("/api/auth/register", json={"email": "other@example.com", "password": "secret123"})
    other = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.get("/api/documents", headers=other).json()["documents"] == []
    assert client.get(f"/api/documents/{doc['id']}", headers=other).status_code == 404
    assert client.delete(f"/api/documents/{doc['id']}", headers=other).status_code == 404
    r = client.post("/api/chat", headers=other,
                    json={"question": "What accuracy did the ensemble achieve?"})
    assert r.json()["grounded"] is False  # cannot see first user's documents

# ---------- documents ----------
def test_upload_txt_docx_duplicate_and_validation(client, auth):
    txt = ("Photosynthesis is the process by which green plants convert sunlight into chemical energy. "
           "Chlorophyll in the leaves absorbs light primarily in the blue and red wavelengths. ") * 4
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("file", ("notes.txt", txt.encode(), "text/plain"))])
    doc = r.json()["documents"][0]
    assert doc["status"] == "indexed" and doc["chunk_count"] >= 1

    buf = io.BytesIO(); d = DocxDocument()
    d.add_paragraph("The water cycle describes evaporation, condensation, and precipitation. " * 6)
    d.save(buf)
    r = client.post("/api/documents/upload", headers=auth, files=[
        ("files", ("cycle.docx", buf.getvalue(),
                   "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))])
    assert r.json()["documents"][0]["status"] == "indexed"

    # duplicate by sha256
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("file", ("notes-copy.txt", txt.encode(), "text/plain"))])
    assert r.json()["documents"][0]["duplicate"] is True
    assert r.json()["documents"][0]["id"] == doc["id"]

    # unsupported + corrupted
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("files", ("evil.exe", b"MZ123", "application/octet-stream"))])
    assert r.json()["documents"][0]["status"] == "failed"
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("files", ("broken.pdf", b"not a pdf at all", "application/pdf"))])
    assert r.json()["documents"][0]["status"] == "failed"

def test_scanned_pdf_needs_ocr(client, auth):
    import fitz
    doc = fitz.open(); doc.new_page(); doc.new_page()  # image-only style: no text
    data = doc.tobytes(); doc.close()
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("files", ("scan.pdf", data, "application/pdf"))])
    body = r.json()["documents"][0]
    assert body["status"] in ("needs_ocr", "failed")
    assert body["chunk_count"] == 0

def test_deletion_removes_vectors(client, auth):
    doc = upload_pdf(client, auth)
    r = client.post("/api/search", headers=auth, json={"query": "EfficientNet ensemble accuracy"})
    assert r.json()["results"]
    r = client.delete(f"/api/documents/{doc['id']}", headers=auth)
    assert r.json()["ok"] is True and r.json()["deleted_vectors"] >= 3
    r = client.post("/api/search", headers=auth, json={"query": "EfficientNet ensemble accuracy"})
    assert r.json()["results"] == []
    assert client.get(f"/api/documents/{doc['id']}", headers=auth).status_code == 404

def test_reindex_and_file(client, auth):
    doc = upload_pdf(client, auth)
    r = client.post(f"/api/documents/{doc['id']}/reindex", headers=auth)
    assert r.json()["status"] == "indexed"
    r = client.get(f"/api/documents/{doc['id']}/file", headers=auth)
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/pdf")

# ---------- unit: chunking / embeddings / vector store / metrics ----------
def test_chunking_strategies():
    pages = [{"page": 1, "text": " ".join(f"Sentence number {i} discusses topic {i % 3} in detail here." for i in range(60))},
             {"page": 2, "text": "Short second page about an entirely different subject matter entirely."}]
    for strategy in ("fixed", "overlapping", "semantic"):
        chunks = chunk_pages(pages, strategy, 300, 50, HashingEmbedder())
        assert chunks, strategy
        assert all(c["page"] in (1, 2) for c in chunks)
        assert [c["chunk_index"] for c in chunks] == list(range(len(chunks)))

def test_embedding_determinism():
    e = HashingEmbedder()
    a, b = e.embed_one("breast ultrasound classification"), e.embed_one("breast ultrasound classification")
    assert a == b and len(a) == 384
    assert e.backend == "hashing-fallback"  # never pretends to be the transformer

def test_vector_store(tmp_path):
    store = PersistentJSONVectorStore(tmp_path / "vs.json")
    e = HashingEmbedder()
    recs = [{"id": f"doc1-chunk{i}", "user_id": 1, "document_id": 1, "filename": "a.pdf",
             "page": i + 1, "chunk_index": i, "text": t, "embedding_model": e.model_id,
             "vector": e.embed_one(t)}
            for i, t in enumerate(["cats are small domestic animals",
                                   "quantum computers use qubits and superposition"])]
    store.upsert(recs)
    hits = store.query(1, e.embed_one("domestic cats"), top_k=1)
    assert hits[0]["page"] == 1
    assert store.query(2, e.embed_one("cats")) == []  # user isolation
    assert store.delete_document(1, 1) == 2
    assert store.count() == 0

def test_metrics_math():
    results = [{"document_id": 1, "page": 2}, {"document_id": 1, "page": 3},
               {"document_id": 2, "page": 1}]
    m = retrieval_metrics(results, expected_document_id=1, expected_pages=[3])
    assert m["precision_at_k"] == pytest.approx(1 / 3, abs=0.001)
    assert m["recall_at_k"] == 1.0
    assert m["mrr"] == 0.5
    assert 0 < m["ndcg_at_k"] < 1

# ---------- research / analytics / settings / health ----------
def test_research_analytics_settings_health(client, auth):
    doc = upload_pdf(client, auth)
    client.post("/api/chat", headers=auth,
                json={"question": "What accuracy did the ensemble achieve?"})
    for kind in ("summary", "key_findings", "methodology", "objectives", "limitations",
                 "conclusions", "study_notes", "qa_pairs"):
        r = client.post("/api/research/summary", headers=auth,
                        json={"document_id": doc["id"], "kind": kind})
        assert r.status_code == 200, (kind, r.text)
        assert r.json()["content"]
    r = client.post("/api/research/extract-findings", headers=auth, json={"document_id": doc["id"]})
    assert "96.58" in r.json()["content"]

    doc2 = upload_pdf(client, auth, name="second.pdf") if False else None
    txt = ("Objective: study river flooding in Bangladesh. Methodology: satellite imagery and "
           "random forest classification were used. Results: flood mapping accuracy reached 91 percent. "
           "Limitations: cloud cover reduced image availability during monsoon season.") * 2
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("file", ("flood.txt", txt.encode(), "text/plain"))])
    flood_id = r.json()["documents"][0]["id"]
    r = client.post("/api/research/compare", headers=auth,
                    json={"document_ids": [doc["id"], flood_id]})
    assert r.status_code == 200
    assert len(r.json()["comparison_table"]) == 5

    ov = client.get("/api/analytics/overview", headers=auth).json()
    assert ov["total_documents"] == 2 and ov["indexed_documents"] == 2
    assert ov["questions_asked"] >= 1 and ov["storage_bytes"] > 0
    perf = client.get("/api/analytics/performance", headers=auth).json()
    assert perf["avg_retrieval_ms"] is not None
    assert len(perf["questions_per_day"]) == 14

    health = client.get("/api/health").json()
    assert health["status"] == "ok"
    assert health["embedding_backend"] in ("hashing-fallback", "sentence-transformers")
    assert health["vector_backend"] in ("json-fallback", "chromadb")
    assert "api_key" not in str(health).lower()

    s = client.get("/api/settings", headers=auth).json()
    assert s["top_k"] == 5
    s = client.put("/api/settings", headers=auth, json={"theme": "light", "top_k": 3}).json()
    assert s["theme"] == "light" and s["top_k"] == 3

def test_empty_analytics(client, auth):
    ov = client.get("/api/analytics/overview", headers=auth).json()
    assert ov["total_documents"] == 0 and ov["recent_documents"] == []
    perf = client.get("/api/analytics/performance", headers=auth).json()
    assert perf["avg_retrieval_ms"] is None  # never invented

# ---------- experiments & evaluation ----------
def test_experiments_and_evaluation(client, auth):
    upload_pdf(client, auth)
    r = client.post("/api/evaluation/dataset/sample", headers=auth)
    assert r.status_code == 201, r.text
    ds = r.json()
    assert ds["is_synthetic"] is True and ds["question_count"] == 4

    r = client.post("/api/experiments/run", headers=auth, json={
        "name": "Chunking comparison", "dataset_id": ds["id"],
        "configurations": [
            {"chunking_strategy": "fixed", "top_k": 3},
            {"chunking_strategy": "overlapping", "retrieval_method": "hybrid", "top_k": 5},
            {"chunking_strategy": "semantic", "rerank": True, "top_k": 10}]})
    assert r.status_code == 201, r.text
    exp = r.json()
    assert exp["status"] == "completed" and len(exp["results"]) == 3
    for res in exp["results"]:
        m = res["metrics"]
        assert 0 <= m["precision_at_k"] <= 1 and 0 <= m["mrr"] <= 1
        assert m["mrr"] > 0  # expected pages are actually retrieved
    r = client.get(f"/api/experiments/{exp['id']}/export?format=csv", headers=auth)
    assert "precision_at_k" in r.text
    r = client.get(f"/api/experiments/{exp['id']}/export?format=json", headers=auth)
    assert r.json()["id"] == exp["id"]

    r = client.post("/api/evaluation/run", headers=auth,
                    json={"dataset_id": ds["id"], "top_k": 5, "retrieval_method": "hybrid"})
    assert r.status_code == 201, r.text
    metrics = r.json()["metrics"]
    assert metrics["question_count"] == 4
    assert metrics["faithfulness"] > 0.5  # extractive answers are supported by context
    assert client.get("/api/evaluation/results", headers=auth).json()["results"]

def test_hybrid_and_rerank_chat(client, auth):
    upload_pdf(client, auth)
    r = client.post("/api/chat", headers=auth, json={
        "question": "Which optimizer was used?", "retrieval_method": "hybrid", "rerank": True})
    body = r.json()
    assert body["grounded"] is True
    assert body["rerank_method"] == "lexical-cross-encoder-style"
    assert body["sources"][0]["page"] == 2

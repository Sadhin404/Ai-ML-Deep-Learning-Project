"""END-TO-END RAG WORKFLOW (priority verification):
Upload PDF -> Extract Text -> Chunk -> Embed -> Store in vector DB ->
Ask Question -> Retrieve Context -> Generate Answer -> Display Citations.
Uses a real generated sample PDF; asserts correct filename + page citation
and unsupported-question handling."""
from tests.conftest import SAMPLE_PAGES, make_pdf

def test_e2e_rag_workflow(client, auth):
    # 1) Upload a real PDF
    pdf = make_pdf(SAMPLE_PAGES)
    r = client.post("/api/documents/upload", headers=auth,
                    files=[("files", ("breast_ultrasound_thesis.pdf", pdf, "application/pdf"))])
    assert r.status_code == 200, r.text
    doc = r.json()["documents"][0]
    assert doc["status"] == "indexed", doc
    assert doc["page_count"] == 3
    assert doc["chunk_count"] >= 3
    assert doc["progress"] == 100
    doc_id = doc["id"]

    # 2) Chunks retain document/page metadata
    r = client.get(f"/api/documents/{doc_id}/chunks", headers=auth)
    chunks = r.json()["chunks"]
    assert chunks and all(c["filename"] == "breast_ultrasound_thesis.pdf" for c in chunks)
    assert {c["page"] for c in chunks} == {1, 2, 3}
    assert all(c["embedding_model"] for c in chunks)

    # 3) Ask a question whose answer is on page 3
    r = client.post("/api/chat", headers=auth, json={
        "question": "What accuracy did the EfficientNet-B3 ensemble achieve?",
        "document_ids": [doc_id], "top_k": 5})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["grounded"] is True
    assert "96.58" in body["answer"], body["answer"]
    # no Gemini key in tests -> must be honestly labeled extractive fallback
    assert body["provider"] == "extractive-fallback"
    assert body["sources"], "citations required"
    top = body["sources"][0]
    assert top["filename"] == "breast_ultrasound_thesis.pdf"
    assert top["page"] == 3, body["sources"]
    assert "96.58" in top["snippet"]
    assert top["score"] > 0
    assert "[breast_ultrasound_thesis.pdf p.3]" in body["answer"]
    assert body["retrieval_ms"] >= 0 and body["response_ms"] >= 0

    # 4) Conversation persisted with sources
    r = client.get(f"/api/conversations/{body['conversation_id']}", headers=auth)
    msgs = r.json()["messages"]
    assert [m["role"] for m in msgs] == ["user", "assistant"]
    assert msgs[1]["sources"][0]["page"] == 3

    # 5) Unsupported question: clearly not found, no fabricated citation
    r = client.post("/api/chat", headers=auth, json={
        "question": "What is the capital city of the Mars colony in the year 2150?",
        "document_ids": [doc_id]})
    body2 = r.json()
    assert body2["grounded"] is False
    assert "could not find" in body2["answer"].lower()
    assert body2["sources"] == []

    # 6) Semantic search finds the methodology page
    r = client.post("/api/search", headers=auth,
                    json={"query": "AdamW optimizer training epochs", "top_k": 3})
    results = r.json()["results"]
    assert results and results[0]["page"] == 2

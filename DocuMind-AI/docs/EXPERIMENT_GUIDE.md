# Experiment Guide — DocuMind AI

## 1. Prepare documents
Upload the PDFs/DOCX/TXT files your questions refer to (Documents page).
Wait for status `indexed`.

## 2. Prepare an evaluation dataset
Evaluation page → **Import sample dataset** (synthetic, for testing), or create your
own: paste JSON or upload a JSON/CSV file with rows:
```json
{"question": "...", "reference_answer": "...",
 "expected_document": "paper.pdf", "expected_pages": [3],
 "relevant_evidence": "..."}
```

## 3. Run a single evaluation
Evaluation page → choose dataset, Top-K, retrieval method, rerank → **Run**.
You get Precision@K, Recall@K, MRR, nDCG@K, faithfulness, answer relevancy,
context precision/recall, latency, and a per-question breakdown.

## 4. Compare configurations (Experiment Lab)
Presets provided for the thesis experiments:
1. **Chunking** — fixed vs overlapping vs semantic
2. **Embedding models** — MiniLM vs mpnet vs bge-small
   (requires `requirements-ml.txt`; under the hashing fallback these rows differ
   only by configuration label, so install ML extras before reporting this experiment)
3. **Retrieval** — dense vs hybrid (BM25 + dense)
4. **Reranking** — off vs on
5. **Top-K** — 3 vs 5 vs 10
6. **LLM** — configured Gemini models (requires API key)

Pick a preset or build custom configurations, choose the dataset, run, then compare
the results table/chart. Export CSV/JSON for your thesis. Every run is saved in
experiment history with its full configuration and dataset version.

## 5. Report honestly
- State the active embedding/vector/LLM backends (`/api/health`) for every result table.
- Use the same dataset version for all compared configurations.
- Synthetic sample results demonstrate the pipeline; thesis claims need your own
  labeled dataset from real documents.

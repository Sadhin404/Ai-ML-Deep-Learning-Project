# Research Methodology — DocuMind AI

## Research problem
How do chunking strategy, embedding model, retrieval method, reranking, and Top-K
affect retrieval quality, answer faithfulness, and latency in a multi-document
RAG system for academic documents?

## System under study
DocuMind AI pipeline: page-level extraction → configurable chunking
(fixed / overlapping / semantic) → embeddings (all-MiniLM-L6-v2, all-mpnet-base-v2,
BAAI/bge-small-en-v1.5) → vector index (ChromaDB) → dense or hybrid (BM25 + dense)
retrieval → optional reranking → grounded LLM generation (Gemini) with verifiable
citations. When ML packages or an API key are unavailable, clearly-labeled fallbacks
(hashing embeddings, JSON vector store, extractive answering) keep the pipeline
runnable; results obtained under fallbacks must be reported as such and are not
comparable to transformer-embedding results.

## Evaluation dataset
Ground-truth format: question, reference answer, expected source document, expected
source pages, relevant evidence. A small synthetic sample dataset is included for
pipeline testing only and must not be presented as real-world research evidence.
For thesis results, build a dataset from your own documents with page-level labels.

## Metrics
Retrieval (per question, averaged):
- **Precision@K** — fraction of retrieved chunks on expected pages/documents.
- **Recall@K** — fraction of expected pages/documents retrieved.
- **MRR** — reciprocal rank of the first relevant chunk.
- **nDCG@K** — rank-discounted relevance gain.

Answer quality (computed from actual generated answers):
- **Faithfulness** — fraction of answer sentences supported by retrieved context.
- **Answer relevancy** — question–answer similarity.
- **Context precision / recall** — relevant share of context / coverage of expected evidence.

System: retrieval latency, response latency, document processing time (measured, ms).

These follow RAGAS concepts with transparent token-overlap implementations so every
number is reproducible without extra services; the framework accepts RAGAS as a
drop-in replacement for the answer-quality metrics.

## Reproducibility
Each experiment records configuration, dataset version, model identifiers, timestamp,
metrics, latency, and errors. Configurations being compared always run against the
same dataset version and the same stored page text. Results export to CSV/JSON for
thesis tables and charts.

## Threats to validity
- Synthetic sample data ≠ real user questions; report dataset construction honestly.
- Fallback embeddings/answering change absolute numbers; always state active backends.
- Page-level relevance labels are coarser than chunk-level labels.
- LLM answers vary by model/version; record the exact model ID per run.

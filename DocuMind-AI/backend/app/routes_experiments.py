"""Research Experiment Lab + Evaluation Framework.
Experiments re-chunk and re-embed stored page text in memory per configuration
and run against the same evaluation dataset, so comparisons are reproducible.
No metric is ever fabricated: everything is computed from actual retrieval."""
import csv, io, json, time
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from . import db as dbmod
from .chunking import chunk_pages
from .config import BACKEND_DIR, get_settings
from .embeddings import get_embedder
from .llm import NOT_FOUND, generate_answer
from .metrics import answer_metrics, average_metrics, retrieval_metrics
from .retrieval import RELEVANCE_THRESHOLD, rank_records
from .services import log_usage, retrieve

router = APIRouter()

def _current_user():
    from .main import current_user
    return current_user

class QuestionIn(BaseModel):
    question: str
    reference_answer: str = ""
    expected_document: Optional[str] = None
    expected_document_id: Optional[int] = None
    expected_pages: list[int] = []
    relevant_evidence: str = ""

class DatasetIn(BaseModel):
    name: str
    questions: list[QuestionIn]
    is_synthetic: bool = False

def _resolve_doc(db, user_id, q):
    if q.expected_document_id:
        doc = db.query(dbmod.Document).filter_by(id=q.expected_document_id, user_id=user_id).first()
        return (doc.id, doc.filename) if doc else (q.expected_document_id, "")
    if q.expected_document:
        if str(q.expected_document).isdigit():
            doc = db.query(dbmod.Document).filter_by(id=int(q.expected_document), user_id=user_id).first()
            if doc: return doc.id, doc.filename
        doc = db.query(dbmod.Document).filter_by(filename=q.expected_document, user_id=user_id).first()
        if doc: return doc.id, doc.filename
        return None, q.expected_document
    return None, ""

def create_dataset(db, user, name, questions, is_synthetic=False):
    ds = dbmod.EvaluationDataset(user_id=user.id, name=name, is_synthetic=is_synthetic,
                                 version=f"{int(time.time())}")
    db.add(ds); db.commit(); db.refresh(ds)
    for q in questions:
        doc_id, doc_name = _resolve_doc(db, user.id, q)
        db.add(dbmod.EvaluationQuestion(
            dataset_id=ds.id, question=q.question, reference_answer=q.reference_answer,
            expected_document_id=doc_id, expected_document_name=doc_name,
            expected_pages_json=json.dumps(q.expected_pages or []),
            relevant_evidence=q.relevant_evidence))
    db.commit(); db.refresh(ds)
    return ds

def dataset_dict(ds, with_questions=False):
    out = {"id": ds.id, "name": ds.name, "version": ds.version,
           "is_synthetic": ds.is_synthetic, "question_count": len(ds.questions),
           "created_at": ds.created_at.isoformat() if ds.created_at else None}
    if with_questions:
        out["questions"] = [{"id": q.id, "question": q.question,
                             "reference_answer": q.reference_answer,
                             "expected_document_id": q.expected_document_id,
                             "expected_document": q.expected_document_name,
                             "expected_pages": json.loads(q.expected_pages_json or "[]"),
                             "relevant_evidence": q.relevant_evidence} for q in ds.questions]
    return out

def own_dataset(db, user_id, dataset_id):
    ds = db.query(dbmod.EvaluationDataset).filter_by(id=dataset_id, user_id=user_id).first()
    if not ds: raise HTTPException(404, "Evaluation dataset not found")
    return ds

@router.post("/api/evaluation/dataset", status_code=201)
async def create_dataset_route(body: Optional[DatasetIn] = None,
                               file: Optional[UploadFile] = File(default=None),
                               user=Depends(_current_user()), db: Session = Depends(dbmod.get_db)):
    if file and file.filename:
        raw = (await file.read()).decode("utf-8", errors="replace")
        if file.filename.lower().endswith(".csv"):
            rows = list(csv.DictReader(io.StringIO(raw)))
            questions = [QuestionIn(
                question=r.get("question", ""), reference_answer=r.get("reference_answer", ""),
                expected_document=r.get("expected_document") or None,
                expected_pages=[int(p) for p in (r.get("expected_pages") or "").replace(";", ",").split(",") if p.strip().isdigit()],
                relevant_evidence=r.get("relevant_evidence", "")) for r in rows if r.get("question")]
            name = Path(file.filename).stem
        else:
            data = json.loads(raw)
            if isinstance(data, dict):
                name = data.get("name", Path(file.filename).stem)
                questions = [QuestionIn(**q) for q in data.get("questions", [])]
            else:
                name = Path(file.filename).stem
                questions = [QuestionIn(**q) for q in data]
        return dataset_dict(create_dataset(db, user, name, questions), with_questions=True)
    if body is None or not body.questions:
        raise HTTPException(422, "Provide JSON {name, questions:[...]} or upload a JSON/CSV file")
    return dataset_dict(create_dataset(db, user, body.name, body.questions, body.is_synthetic),
                        with_questions=True)

@router.post("/api/evaluation/dataset/sample", status_code=201)
def import_sample_dataset(user=Depends(_current_user()), db: Session = Depends(dbmod.get_db)):
    path = BACKEND_DIR / "sample_data" / "sample_evaluation_dataset.json"
    if not path.exists(): raise HTTPException(404, "Sample dataset file missing")
    data = json.loads(path.read_text())
    questions = [QuestionIn(**q) for q in data["questions"]]
    ds = create_dataset(db, user, data.get("name", "Sample evaluation dataset (synthetic)"),
                        questions, is_synthetic=True)
    out = dataset_dict(ds, with_questions=True)
    out["note"] = ("Synthetic sample for pipeline testing only — not real-world research evidence. "
                   "Expected documents/pages refer to the bundled sample PDF.")
    return out

@router.get("/api/evaluation/datasets")
def list_datasets(user=Depends(_current_user()), db: Session = Depends(dbmod.get_db)):
    rows = (db.query(dbmod.EvaluationDataset).filter_by(user_id=user.id)
            .order_by(dbmod.EvaluationDataset.created_at.desc()).all())
    return {"datasets": [dataset_dict(d) for d in rows]}

@router.get("/api/evaluation/datasets/{dataset_id}")
def get_dataset(dataset_id: int, user=Depends(_current_user()), db: Session = Depends(dbmod.get_db)):
    return dataset_dict(own_dataset(db, user.id, dataset_id), with_questions=True)

class ConfigIn(BaseModel):
    chunking_strategy: str = "overlapping"
    embedding_model: Optional[str] = None
    retrieval_method: str = "dense"
    rerank: bool = False
    top_k: int = 5
    chunk_size: Optional[int] = None
    chunk_overlap: Optional[int] = None
    llm_model: Optional[str] = None

class ExperimentIn(BaseModel):
    name: str = "Experiment"
    dataset_id: Optional[int] = None
    configurations: list[ConfigIn]

def run_configuration(db, user, dataset, cfg):
    s = get_settings()
    started = time.perf_counter()
    embedder = get_embedder(cfg.embedding_model or s.embedding_model)
    docs = (db.query(dbmod.Document)
            .filter(dbmod.Document.user_id == user.id, dbmod.Document.status == "indexed").all())
    records = []
    for doc in docs:
        chunks = chunk_pages(doc.pages, cfg.chunking_strategy,
                             cfg.chunk_size or s.chunk_size,
                             cfg.chunk_overlap if cfg.chunk_overlap is not None else s.chunk_overlap,
                             embedder)
        vectors = embedder.embed([c["text"] for c in chunks])
        for c, v in zip(chunks, vectors):
            records.append({"id": f"exp-doc{doc.id}-chunk{c['chunk_index']}",
                            "user_id": user.id, "document_id": doc.id, "filename": doc.filename,
                            "page": c["page"], "chunk_index": c["chunk_index"],
                            "text": c["text"], "embedding_model": embedder.model_id, "vector": v})
    per_question, latencies = [], []
    for q in dataset.questions:
        q_started = time.perf_counter()
        qvec = embedder.embed_one(q.question)
        results = rank_records(q.question, qvec, records, top_k=cfg.top_k,
                               method=cfg.retrieval_method, rerank=cfg.rerank)
        latencies.append((time.perf_counter() - q_started) * 1000)
        per_question.append(retrieval_metrics(
            results, expected_document_id=q.expected_document_id,
            expected_pages=json.loads(q.expected_pages_json or "[]"),
            expected_name=q.expected_document_name))
    metrics = average_metrics(per_question, ["precision_at_k", "recall_at_k", "mrr", "ndcg_at_k"])
    metrics["avg_latency_ms"] = round(sum(latencies) / len(latencies), 2) if latencies else 0.0
    metrics["question_count"] = len(dataset.questions)
    metrics["chunk_count"] = len(records)
    metrics["embedding_backend"] = embedder.backend
    metrics["embedding_model_actual"] = embedder.model_id
    return metrics, (time.perf_counter() - started) * 1000

def experiment_dict(exp, with_results=False):
    out = {"id": exp.id, "name": exp.name, "kind": exp.kind, "dataset_id": exp.dataset_id,
           "dataset_version": exp.dataset_version, "status": exp.status, "error": exp.error,
           "config": json.loads(exp.config_json or "{}"),
           "metrics": json.loads(exp.metrics_json or "{}"),
           "created_at": exp.created_at.isoformat() if exp.created_at else None}
    if with_results:
        out["results"] = [{"id": r.id, "config": json.loads(r.config_json or "{}"),
                           "metrics": json.loads(r.metrics_json or "{}"),
                           "latency_ms": r.latency_ms, "error": r.error} for r in exp.results]
    return out

def own_experiment(db, user_id, exp_id):
    exp = db.query(dbmod.Experiment).filter_by(id=exp_id, user_id=user_id).first()
    if not exp: raise HTTPException(404, "Experiment not found")
    return exp

@router.post("/api/experiments/run", status_code=201)
def run_experiment(body: ExperimentIn, user=Depends(_current_user()),
                   db: Session = Depends(dbmod.get_db)):
    if not body.configurations: raise HTTPException(422, "Provide at least one configuration")
    if body.dataset_id:
        dataset = own_dataset(db, user.id, body.dataset_id)
    else:
        dataset = (db.query(dbmod.EvaluationDataset).filter_by(user_id=user.id)
                   .order_by(dbmod.EvaluationDataset.created_at.desc()).first())
        if not dataset:
            raise HTTPException(422, "No evaluation dataset. Create one via POST /api/evaluation/dataset "
                                     "or import the sample via POST /api/evaluation/dataset/sample")
    exp = dbmod.Experiment(user_id=user.id, name=body.name, kind="experiment",
                           dataset_id=dataset.id, dataset_version=dataset.version,
                           config_json=json.dumps({"configurations": [c.model_dump() for c in body.configurations]}),
                           status="running")
    db.add(exp); db.commit(); db.refresh(exp)
    try:
        for cfg in body.configurations:
            metrics, latency = run_configuration(db, user, dataset, cfg)
            db.add(dbmod.ExperimentResult(experiment_id=exp.id,
                                          config_json=json.dumps(cfg.model_dump()),
                                          metrics_json=json.dumps(metrics), latency_ms=latency))
        exp.status = "completed"; db.commit()
    except Exception as e:
        exp.status = "failed"; exp.error = str(e); db.commit()
        raise HTTPException(500, f"Experiment failed: {e}")
    db.refresh(exp)
    log_usage(db, user.id, "experiment")
    return experiment_dict(exp, with_results=True)

@router.get("/api/experiments")
def list_experiments(user=Depends(_current_user()), db: Session = Depends(dbmod.get_db)):
    rows = (db.query(dbmod.Experiment).filter_by(user_id=user.id, kind="experiment")
            .order_by(dbmod.Experiment.created_at.desc()).all())
    return {"experiments": [experiment_dict(e) for e in rows]}

@router.get("/api/experiments/{exp_id}")
def get_experiment(exp_id: int, user=Depends(_current_user()), db: Session = Depends(dbmod.get_db)):
    return experiment_dict(own_experiment(db, user.id, exp_id), with_results=True)

@router.get("/api/experiments/{exp_id}/results")
def get_experiment_results(exp_id: int, user=Depends(_current_user()),
                           db: Session = Depends(dbmod.get_db)):
    exp = own_experiment(db, user.id, exp_id)
    return {"experiment_id": exp.id, "results": experiment_dict(exp, with_results=True)["results"]}

@router.get("/api/experiments/{exp_id}/export")
def export_experiment(exp_id: int, format: str = "csv", user=Depends(_current_user()),
                      db: Session = Depends(dbmod.get_db)):
    exp = own_experiment(db, user.id, exp_id)
    data = experiment_dict(exp, with_results=True)
    if format == "json":
        return Response(json.dumps(data, indent=2), media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="experiment-{exp.id}.json"'})
    buf = io.StringIO(); writer = csv.writer(buf)
    writer.writerow(["experiment_id", "name", "chunking_strategy", "embedding_model",
                     "retrieval_method", "rerank", "top_k", "precision_at_k", "recall_at_k",
                     "mrr", "ndcg_at_k", "avg_latency_ms", "chunk_count"])
    for r in data["results"]:
        c, m = r["config"], r["metrics"]
        writer.writerow([exp.id, exp.name, c.get("chunking_strategy"), c.get("embedding_model"),
                         c.get("retrieval_method"), c.get("rerank"), c.get("top_k"),
                         m.get("precision_at_k"), m.get("recall_at_k"), m.get("mrr"),
                         m.get("ndcg_at_k"), m.get("avg_latency_ms"), m.get("chunk_count")])
    return PlainTextResponse(buf.getvalue(), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="experiment-{exp.id}.csv"'})

class EvaluationIn(BaseModel):
    dataset_id: int
    top_k: int = 5
    retrieval_method: str = "dense"
    rerank: bool = False

@router.post("/api/evaluation/run", status_code=201)
def run_evaluation(body: EvaluationIn, user=Depends(_current_user()),
                   db: Session = Depends(dbmod.get_db)):
    dataset = own_dataset(db, user.id, body.dataset_id)
    started = time.perf_counter()
    rows = []
    for q in dataset.questions:
        results, retrieval_ms = retrieve(user.id, q.question, top_k=body.top_k,
                                         method=body.retrieval_method, rerank=body.rerank)
        relevant = [r for r in results if r["score"] >= RELEVANCE_THRESHOLD]
        if relevant:
            answer, provider, model, _ = generate_answer(q.question, relevant)
        else:
            answer, provider, model = NOT_FOUND, "extractive-fallback", "extractive"
        rm = retrieval_metrics(results, expected_document_id=q.expected_document_id,
                               expected_pages=json.loads(q.expected_pages_json or "[]"),
                               expected_name=q.expected_document_name)
        am = answer_metrics(q.question, answer, [r["text"] for r in results], q.reference_answer)
        rows.append({"question": q.question, "answer": answer, "provider": provider,
                     "retrieval_ms": round(retrieval_ms, 2), **rm, **am,
                     "sources": [{"filename": r["filename"], "page": r["page"], "score": r["score"]}
                                 for r in results]})
    keys = ["precision_at_k", "recall_at_k", "mrr", "ndcg_at_k", "faithfulness",
            "answer_relevancy", "context_precision", "context_recall"]
    summary = average_metrics(rows, keys)
    summary["question_count"] = len(rows)
    summary["avg_retrieval_ms"] = round(sum(r["retrieval_ms"] for r in rows) / len(rows), 2) if rows else 0.0
    exp = dbmod.Experiment(user_id=user.id, name=f"Evaluation: {dataset.name}", kind="evaluation",
                           dataset_id=dataset.id, dataset_version=dataset.version,
                           config_json=json.dumps(body.model_dump()),
                           metrics_json=json.dumps(summary), status="completed")
    db.add(exp); db.commit(); db.refresh(exp)
    db.add(dbmod.ExperimentResult(experiment_id=exp.id, config_json=json.dumps(body.model_dump()),
                                  metrics_json=json.dumps({"summary": summary, "per_question": rows}),
                                  latency_ms=(time.perf_counter() - started) * 1000))
    db.commit(); db.refresh(exp)
    log_usage(db, user.id, "evaluation")
    return {"id": exp.id, "dataset_id": dataset.id, "metrics": summary, "per_question": rows,
            "created_at": exp.created_at.isoformat() if exp.created_at else None}

@router.get("/api/evaluation/results")
def evaluation_results(user=Depends(_current_user()), db: Session = Depends(dbmod.get_db)):
    rows = (db.query(dbmod.Experiment).filter_by(user_id=user.id, kind="evaluation")
            .order_by(dbmod.Experiment.created_at.desc()).limit(20).all())
    return {"results": [experiment_dict(e, with_results=True) for e in rows]}

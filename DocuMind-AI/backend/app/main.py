import csv, hashlib, io, json, logging, re, time
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi import (Depends, FastAPI, File, Form, Header, HTTPException, Request,
                     UploadFile)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
import os as _os
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from . import db as dbmod
from .config import EMBEDDING_MODELS, LLM_MODELS, get_settings
from .embeddings import embedding_backend_name, get_embedder
from .llm import NOT_FOUND, generate_answer, generate_from_context, generate_quiz
from .retrieval import RELEVANCE_THRESHOLD, RERANK_METHOD_NAME
from .security import create_token, decode_token, hash_password, verify_password
from .services import (extract_aspect, extract_summary, format_cited, log_usage,
                       process_document, retrieve, snippet, source_dict)
from .vectorstore import get_vector_store, vector_backend_name

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("documind")  # never log document content or secrets

from contextlib import asynccontextmanager
@asynccontextmanager
async def lifespan(_app):
    dbmod.init_db(); get_vector_store(); yield

app = FastAPI(title="DocuMind AI API", version="1.0.0", lifespan=lifespan,
              description="Research-oriented RAG platform for multi-document QA.")
app.add_middleware(CORSMiddleware, allow_origins=list(get_settings().cors_origins),
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# ---------------- rate limiting (simple in-memory) ----------------
_rate = defaultdict(list)
def rate_limit(key: str, limit=60, window=60):
    now = time.time()
    hits = [t for t in _rate[key] if now - t < window]
    if len(hits) >= limit:
        raise HTTPException(429, "Rate limit exceeded, please slow down.")
    hits.append(now); _rate[key] = hits

# ---------------- auth ----------------
def current_user(authorization: str = Header(default=""),
                 db: Session = Depends(dbmod.get_db)) -> dbmod.User:
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Missing Bearer token")
    payload = decode_token(authorization[7:].strip())
    if not payload:
        raise HTTPException(401, "Invalid or expired token")
    user = db.get(dbmod.User, int(payload["sub"]))
    if not user:
        raise HTTPException(401, "User not found")
    return user

class RegisterIn(BaseModel):
    email: str; password: str = Field(min_length=6); name: str = ""
class LoginIn(BaseModel):
    email: str; password: str

def user_dict(u): return {"id": u.id, "email": u.email, "name": u.name,
                          "created_at": u.created_at.isoformat() if u.created_at else None}

@app.post("/api/auth/register", status_code=201)
def register(body: RegisterIn, db: Session = Depends(dbmod.get_db)):
    email = body.email.strip().lower()
    if "@" not in email: raise HTTPException(422, "Invalid email")
    if db.query(dbmod.User).filter_by(email=email).first():
        raise HTTPException(409, "Email already registered")
    user = dbmod.User(email=email, name=body.name, password_hash=hash_password(body.password))
    db.add(user); db.commit(); db.refresh(user)
    tok = create_token(user.id, user.email)
    return {"access_token": tok, "token": tok, "token_type": "bearer", "user": user_dict(user)}

@app.post("/api/auth/login")
def login(body: LoginIn, db: Session = Depends(dbmod.get_db)):
    user = db.query(dbmod.User).filter_by(email=body.email.strip().lower()).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Invalid email or password")
    tok = create_token(user.id, user.email)
    return {"access_token": tok, "token": tok, "token_type": "bearer", "user": user_dict(user)}

@app.post("/api/auth/guest", status_code=201)
def guest(db: Session = Depends(dbmod.get_db)):
    """Guest session: use DocuMind without registering. Data stays isolated per guest."""
    import uuid as _uuid
    user = dbmod.User(name="Guest", email=f"guest-{_uuid.uuid4().hex[:12]}@documind.local",
                      password_hash=hash_password(_uuid.uuid4().hex))
    db.add(user); db.commit(); db.refresh(user)
    tok = create_token(user.id, user.email)
    return {"access_token": tok, "token": tok, "token_type": "bearer", "user": user_dict(user), "guest": True}

@app.post("/api/auth/logout")
def logout(user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    if user.email.startswith("guest-") and user.email.endswith("@documind.local"):
        # Ephemeral guest: erase all guest data on logout.
        for doc in db.query(dbmod.Document).filter_by(user_id=user.id).all():
            if doc.stored_path:
                try: Path(doc.stored_path).unlink(missing_ok=True)
                except OSError: pass
        for model in (dbmod.DocumentChunk, dbmod.Message, dbmod.UsageEvent, dbmod.Document,
                      dbmod.Conversation, dbmod.Experiment, dbmod.EvaluationDataset, dbmod.UserSettings):
            db.query(model).filter_by(user_id=user.id).delete(synchronize_session=False)
        db.delete(user); db.commit()
        return {"ok": True, "message": "Guest session ended and guest data erased."}
    return {"ok": True, "message": "Logged out (stateless JWT: discard the token client-side)."}

@app.get("/api/auth/me")
def me(user: dbmod.User = Depends(current_user)):
    return {"user": user_dict(user)}

# ---------------- health / settings ----------------
DEFAULT_SETTINGS = {"theme": "dark", "embedding_model": None, "chunking_strategy": "overlapping",
                    "chunk_size": None, "chunk_overlap": None, "top_k": 5,
                    "retrieval_method": "dense", "rerank": False, "llm_model": None}

def user_settings(db, user_id):
    s = get_settings()
    defaults = {**DEFAULT_SETTINGS, "embedding_model": s.embedding_model,
                "chunk_size": s.chunk_size, "chunk_overlap": s.chunk_overlap,
                "llm_model": s.gemini_model}
    row = db.get(dbmod.UserSettings, user_id)
    if row:
        try: defaults.update(json.loads(row.settings_json or "{}"))
        except Exception: pass
    return defaults

@app.get("/api/health")
def health():
    s = get_settings()
    return {"status": "ok", "llm_configured": bool(s.gemini_api_key),
            "llm_provider": "gemini" if s.gemini_api_key else "extractive-fallback",
            "llm_model": s.gemini_model,
            "embedding_backend": embedding_backend_name(),
            "embedding_model": s.embedding_model,
            "embedding_fallback": embedding_backend_name() != "sentence-transformers",
            "vector_backend": vector_backend_name(),
            "models": {"embedding": EMBEDDING_MODELS, "llm": LLM_MODELS}}

class SettingsIn(BaseModel):
    theme: Optional[str] = None; embedding_model: Optional[str] = None
    chunking_strategy: Optional[str] = None; chunk_size: Optional[int] = None
    chunk_overlap: Optional[int] = None; top_k: Optional[int] = None
    retrieval_method: Optional[str] = None; rerank: Optional[bool] = None
    llm_model: Optional[str] = None

@app.get("/api/settings")
def get_settings_route(user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    s = get_settings()
    return {**user_settings(db, user.id),
            "embedding_backend": embedding_backend_name(),
            "vector_backend": vector_backend_name(),
            "llm_configured": bool(s.gemini_api_key),
            "available_embedding_models": EMBEDDING_MODELS,
            "available_llm_models": LLM_MODELS}  # API keys are never returned

@app.put("/api/settings")
def put_settings(body: SettingsIn, user: dbmod.User = Depends(current_user),
                 db: Session = Depends(dbmod.get_db)):
    current = user_settings(db, user.id)
    for k, v in body.model_dump(exclude_none=True).items(): current[k] = v
    row = db.get(dbmod.UserSettings, user.id)
    if row: row.settings_json = json.dumps(current)
    else: db.add(dbmod.UserSettings(user_id=user.id, settings_json=json.dumps(current)))
    db.commit()
    return get_settings_route(user, db)

# ---------------- documents ----------------
def doc_dict(d: dbmod.Document, duplicate=False):
    return {"id": d.id, "filename": d.filename, "file_type": d.file_type,
            "file_size": d.file_size, "status": d.status, "progress": d.progress,
            "page_count": d.page_count, "pages": d.page_count,
            "chunk_count": d.chunk_count, "chunks": d.chunk_count,
            "processing_ms": d.processing_ms, "error": d.error,
            "chunking_strategy": d.chunking_strategy, "chunk_size": d.chunk_size,
            "chunk_overlap": d.chunk_overlap, "embedding_model": d.embedding_model,
            "embedding_backend": d.embedding_backend, "duplicate": duplicate,
            "metadata": d.metadata_dict,
            "created_at": d.created_at.isoformat() if d.created_at else None,
            "upload_date": d.created_at.isoformat() if d.created_at else None}

def own_document(db, user_id, doc_id):
    doc = db.query(dbmod.Document).filter_by(id=doc_id, user_id=user_id).first()
    if not doc: raise HTTPException(404, "Document not found")
    return doc

ALLOWED = {"pdf", "docx", "txt"}

@app.post("/api/documents/upload")
async def upload(request: Request, files: list[UploadFile] = File(default=[]),
                 file: Optional[UploadFile] = File(default=None),
                 chunking_strategy: Optional[str] = Form(default=None),
                 chunk_size: Optional[int] = Form(default=None),
                 chunk_overlap: Optional[int] = Form(default=None),
                 embedding_model: Optional[str] = Form(default=None),
                 user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    rate_limit(f"upload:{user.id}", limit=30)
    uploads = [f for f in (files or []) if f and f.filename]
    if file and file.filename: uploads.append(file)
    if not uploads: raise HTTPException(422, "No files provided (field 'files' or 'file')")
    s = get_settings(); prefs = user_settings(db, user.id)
    results = []
    for up in uploads:
        filename = Path(up.filename).name
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext not in ALLOWED:
            results.append({"filename": filename, "status": "failed",
                            "error": f"Unsupported format .{ext}. Allowed: PDF, DOCX, TXT."})
            continue
        data = await up.read()
        if len(data) > s.max_upload_bytes:
            results.append({"filename": filename, "status": "failed",
                            "error": f"File exceeds {s.max_upload_mb} MB limit."})
            continue
        if not data:
            results.append({"filename": filename, "status": "failed", "error": "Empty file."})
            continue
        sha = hashlib.sha256(data).hexdigest()
        existing = db.query(dbmod.Document).filter_by(user_id=user.id, sha256=sha).first()
        if existing:
            results.append(doc_dict(existing, duplicate=True)); continue
        doc = dbmod.Document(
            user_id=user.id, filename=filename, file_type=ext, file_size=len(data),
            sha256=sha, status="uploaded",
            chunking_strategy=chunking_strategy or prefs["chunking_strategy"],
            chunk_size=chunk_size or prefs["chunk_size"],
            chunk_overlap=chunk_overlap if chunk_overlap is not None else prefs["chunk_overlap"],
            embedding_model=embedding_model or prefs["embedding_model"])
        db.add(doc); db.commit(); db.refresh(doc)
        stored = s.data_dir / "uploads" / f"user{user.id}" / f"{doc.id}_{filename}"
        stored.parent.mkdir(parents=True, exist_ok=True)
        stored.write_bytes(data)
        doc.stored_path = str(stored); db.commit()
        process_document(db, doc, data)
        results.append(doc_dict(doc))
    return {"documents": results}

@app.get("/api/documents")
def list_documents(user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    docs = (db.query(dbmod.Document).filter_by(user_id=user.id)
            .order_by(dbmod.Document.created_at.desc()).all())
    return {"documents": [doc_dict(d) for d in docs]}

@app.get("/api/documents/{doc_id}")
def get_document(doc_id: int, user: dbmod.User = Depends(current_user),
                 db: Session = Depends(dbmod.get_db)):
    return doc_dict(own_document(db, user.id, doc_id))

@app.delete("/api/documents/{doc_id}")
def delete_document(doc_id: int, user: dbmod.User = Depends(current_user),
                    db: Session = Depends(dbmod.get_db)):
    doc = own_document(db, user.id, doc_id)
    removed = get_vector_store().delete_document(user.id, doc.id)
    if doc.stored_path and Path(doc.stored_path).exists():
        Path(doc.stored_path).unlink()
    db.delete(doc); db.commit()
    return {"ok": True, "deleted_vectors": removed}

@app.post("/api/documents/{doc_id}/reindex")
def reindex(doc_id: int, user: dbmod.User = Depends(current_user),
            db: Session = Depends(dbmod.get_db)):
    doc = own_document(db, user.id, doc_id)
    if not doc.stored_path or not Path(doc.stored_path).exists():
        raise HTTPException(410, "Original file no longer available for reindexing")
    process_document(db, doc, Path(doc.stored_path).read_bytes())
    return doc_dict(doc)

@app.get("/api/documents/{doc_id}/file")
def document_file(doc_id: int, user: dbmod.User = Depends(current_user),
                  db: Session = Depends(dbmod.get_db)):
    doc = own_document(db, user.id, doc_id)
    if not doc.stored_path or not Path(doc.stored_path).exists():
        raise HTTPException(404, "File not found")
    media = {"pdf": "application/pdf",
             "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
             "txt": "text/plain"}[doc.file_type]
    return FileResponse(doc.stored_path, media_type=media, filename=doc.filename)

@app.get("/api/documents/{doc_id}/chunks")
def document_chunks(doc_id: int, user: dbmod.User = Depends(current_user),
                    db: Session = Depends(dbmod.get_db)):
    doc = own_document(db, user.id, doc_id)
    chunks = (db.query(dbmod.DocumentChunk).filter_by(document_id=doc.id)
              .order_by(dbmod.DocumentChunk.chunk_index).all())
    return {"chunks": [{"id": c.id, "chunk_id": c.id, "document_id": c.document_id,
                        "filename": c.filename, "page": c.page, "chunk_index": c.chunk_index,
                        "text": c.text, "embedding_model": c.embedding_model} for c in chunks]}

# ---------------- chat ----------------
class ChatIn(BaseModel):
    question: str
    conversation_id: Optional[int] = None
    document_ids: Optional[list[int]] = None
    top_k: int = 5
    retrieval_method: str = "dense"
    rerank: bool = False
    mode: str = "grounded"  # grounded | general
    focus_topics: Optional[list[str]] = None
    only_document: bool = False

def run_chat(db, user, question, conversation_id=None, document_ids=None,
             top_k=5, retrieval_method="dense", rerank=False, mode="grounded", focus_topics=None, only_document=False):
    started = time.perf_counter()
    prefs = user_settings(db, user.id)
    # Follow-up context: previous turns help short questions like "eta kivabe?" / "aro bolo"
    history_text, prev_question = "", ""
    if conversation_id:
        prior = (db.query(dbmod.Message).filter_by(conversation_id=conversation_id, user_id=user.id)
                 .order_by(dbmod.Message.id.desc()).limit(4).all())[::-1]
        history_text = "\n".join(f"{m.role}: {m.content[:400]}" for m in prior)
        prev_qs = [m.content for m in prior if m.role == "user"]
        prev_question = prev_qs[-1] if prev_qs else ""
    retrieval_query = f"{prev_question} {question}" if prev_question and len(question.split()) <= 8 else question
    results, retrieval_ms = retrieve(user.id, retrieval_query, top_k=top_k,
                                     document_ids=document_ids or None,
                                     method=retrieval_method, rerank=rerank,
                                     embedding_model=prefs["embedding_model"])
    relevant = [r for r in results if r["score"] >= RELEVANCE_THRESHOLD]
    # Overview/summary/methodology questions need broad document coverage, not just top hits.
    qlow = question.lower()
    if any(k in qlow for k in ("summary", "overview", "saransho", "সারাংশ", "methodology", "mathodology",
                               "ki niye", "ki nia", "explain", "bujhao", "বুঝিয়ে", "ব্যাখ্যা")):
        cq = db.query(dbmod.DocumentChunk).filter_by(user_id=user.id)
        if document_ids:
            cq = cq.filter(dbmod.DocumentChunk.document_id.in_(document_ids))
        all_chunks = cq.order_by(dbmod.DocumentChunk.document_id, dbmod.DocumentChunk.chunk_index).all()
        if all_chunks:
            step = max(1, len(all_chunks) // 10)
            seen = {r["id"] for r in relevant}
            for c in all_chunks[::step][:10]:
                cid = f"doc{c.document_id}-chunk{c.chunk_index}"
                if cid not in seen:
                    relevant.append({"id": cid, "document_id": c.document_id, "filename": c.filename,
                                     "page": c.page, "chunk_index": c.chunk_index, "text": c.text, "score": 0.5})
    if only_document:
        mode = "grounded"; focus_topics = None
    has_docs = db.query(dbmod.Document).filter_by(user_id=user.id).count() > 0
    if mode == "general" or not has_docs or focus_topics:
        # No PDF uploaded yet: chat works like a normal Gemini chat.
        mode = "general"
        # Outside questions must not drag paper data in: only strongly relevant excerpts count.
        strong = [] if focus_topics else [r for r in relevant if r.get("score", 0) >= 0.15]
        answer, provider, model, token_count = generate_answer(
            question, strong, model=prefs["llm_model"], mode=mode, history=history_text, focus_topics=focus_topics)
        grounded = bool(strong)
        sources = [source_dict(r) for r in strong]
    elif relevant:
        answer, provider, model, token_count = generate_answer(
            question, relevant, model=prefs["llm_model"], mode=mode, history=history_text, focus_topics=focus_topics)
        grounded = True
        sources = [source_dict(r) for r in relevant]
    elif has_docs:
        # Cross-language safety net (e.g. English question on a Bangla PDF, or
        # Bangla question on an English PDF): retrieval may miss, so let Gemini
        # check sampled document excerpts under the strict grounded rules.
        cq = db.query(dbmod.DocumentChunk).filter_by(user_id=user.id)
        if document_ids:
            cq = cq.filter(dbmod.DocumentChunk.document_id.in_(document_ids))
        all_chunks = cq.order_by(dbmod.DocumentChunk.document_id, dbmod.DocumentChunk.chunk_index).all()
        step = max(1, len(all_chunks) // 8)
        sampled = [{"id": f"doc{c.document_id}-chunk{c.chunk_index}", "document_id": c.document_id,
                    "filename": c.filename, "page": c.page, "chunk_index": c.chunk_index,
                    "text": c.text, "score": 0.5} for c in all_chunks[::step][:8]]
        answer, provider, model, token_count = generate_answer(
            question, sampled, model=prefs["llm_model"], mode="grounded", history=history_text, strict_check=True)
        low = answer.lower()
        if provider == "extractive-fallback" or any(k in low for k in (
                "not available in the document", "not in the document", "could not find",
                "pawa jay ni", "পাওয়া যায়নি", "পাওয়া যায় না", "পাওয়া যায় না", "নেই", "nei", "not mentioned", "not available")):
            words = set(re.findall(r"[a-z]+", qlow))
            if words & {"bangla", "banglay", "banglai", "banglate"} or any("\u0980" <= ch <= "\u09ff" for ch in question):
                answer = "দুঃখিত, এই তথ্যটি আপলোড করা ডকুমেন্টে পাওয়া যায়নি। প্রশ্নটি অন্যভাবে করে দেখুন, অথবা এই বিষয়ের ডকুমেন্ট আপলোড করুন।"
            elif words & {"koro","bolo","amake","ki","kivabe","kivasbe","hoi","hoy","ache","nai","bujhao","daw","dao","keno","koto","mane"}:
                answer = "Dukkhito, ei tottho-ta upload kora document-e pawa jay ni. Question-ta onnovabe kore dekho, ba ei topic-er document upload koro."
            else:
                answer = NOT_FOUND
            grounded = False; sources = []
        else:
            grounded = True
            cited = [r for r in sampled if f"[{r['filename']} p.{r['page']}]" in answer]
            sources = [source_dict(r) for r in (cited or sampled[:3])]
    else:
        words = set(re.findall(r"[a-z]+", qlow))
        if words & {"bangla", "banglay", "banglai", "banglate"} or any("\u0980" <= ch <= "\u09ff" for ch in question):
            not_found = "দুঃখিত, এই তথ্যটি আপলোড করা ডকুমেন্টে পাওয়া যায়নি। প্রশ্নটি অন্যভাবে করে দেখুন, অথবা এই বিষয়ের ডকুমেন্ট আপলোড করুন।"
        elif words & {"koro","bolo","amake","ki","kivabe","kivasbe","kivabe","hoi","hoy","ache","nai","bujhao","daw","dao","keno","koto","mane"}:
            not_found = "Dukkhito, ei tottho-ta upload kora document-e pawa jay ni. Question-ta onnovabe kore dekho, ba ei topic-er document upload koro."
        else:
            not_found = NOT_FOUND
        answer, provider, model, token_count = not_found, "extractive-fallback", "extractive", None
        grounded = False
        sources = []
    response_ms = (time.perf_counter() - started) * 1000
    # persist conversation/messages/sources
    conv = None
    if conversation_id:
        conv = db.query(dbmod.Conversation).filter_by(id=conversation_id, user_id=user.id).first()
        if not conv: raise HTTPException(404, "Conversation not found")
    if conv is None:
        conv = dbmod.Conversation(user_id=user.id, title=question[:80],
                                  document_ids_json=json.dumps(document_ids or []))
        db.add(conv); db.commit(); db.refresh(conv)
    db.add(dbmod.Message(conversation_id=conv.id, user_id=user.id, role="user", content=question))
    assistant = dbmod.Message(conversation_id=conv.id, user_id=user.id, role="assistant",
                              content=answer, provider=provider, model=model, grounded=grounded,
                              retrieval_ms=retrieval_ms, response_ms=response_ms)
    db.add(assistant); db.commit(); db.refresh(assistant)
    for src in sources:
        db.add(dbmod.Source(message_id=assistant.id, document_id=src["document_id"],
                            filename=src["filename"], page=src["page"], chunk_id=src["chunk_id"],
                            chunk_index=src["chunk_index"], snippet=src["snippet"], score=src["score"]))
    conv.updated_at = datetime.now(timezone.utc); db.commit()
    log_usage(db, user.id, "chat", model=model, provider=provider,
              retrieval_ms=retrieval_ms, response_ms=response_ms, token_count=token_count)
    return {"conversation_id": conv.id, "message_id": assistant.id, "answer": answer,
            "provider": provider, "model": model, "sources": sources,
            "retrieval_ms": round(retrieval_ms, 2), "response_ms": round(response_ms, 2),
            "grounded": grounded, "retrieval_method": retrieval_method,
            "rerank_method": RERANK_METHOD_NAME if rerank else None}

@app.post("/api/chat")
def chat(body: ChatIn, user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    rate_limit(f"chat:{user.id}", limit=60)
    if not body.question.strip(): raise HTTPException(422, "Question is empty")
    return run_chat(db, user, body.question.strip(), body.conversation_id,
                    body.document_ids, 10 if body.only_document else body.top_k, body.retrieval_method, body.rerank, mode=body.mode, focus_topics=body.focus_topics, only_document=body.only_document)

class RegenerateIn(BaseModel):
    message_id: int

@app.post("/api/chat/regenerate")
def regenerate(body: RegenerateIn, user: dbmod.User = Depends(current_user),
               db: Session = Depends(dbmod.get_db)):
    msg = db.query(dbmod.Message).filter_by(id=body.message_id, user_id=user.id).first()
    if not msg: raise HTTPException(404, "Message not found")
    prior = (db.query(dbmod.Message)
             .filter(dbmod.Message.conversation_id == msg.conversation_id,
                     dbmod.Message.id < msg.id, dbmod.Message.role == "user")
             .order_by(dbmod.Message.id.desc()).first())
    if not prior: raise HTTPException(422, "No preceding user question to regenerate from")
    conv = db.get(dbmod.Conversation, msg.conversation_id)
    doc_ids = json.loads(conv.document_ids_json or "[]") if conv else []
    return run_chat(db, user, prior.content, msg.conversation_id, doc_ids or None)

def conversation_dict(db, conv, with_messages=False):
    out = {"id": conv.id, "title": conv.title,
           "document_ids": json.loads(conv.document_ids_json or "[]"),
           "created_at": conv.created_at.isoformat() if conv.created_at else None,
           "updated_at": conv.updated_at.isoformat() if conv.updated_at else None}
    if with_messages:
        msgs = []
        for m in conv.messages:
            msgs.append({"id": m.id, "role": m.role, "content": m.content,
                         "provider": m.provider, "model": m.model, "grounded": m.grounded,
                         "retrieval_ms": m.retrieval_ms, "response_ms": m.response_ms,
                         "created_at": m.created_at.isoformat() if m.created_at else None,
                         "sources": [{"document_id": s.document_id, "filename": s.filename,
                                      "page": s.page, "chunk_id": s.chunk_id,
                                      "chunk_index": s.chunk_index, "snippet": s.snippet,
                                      "score": s.score} for s in m.sources]})
        out["messages"] = msgs
    return out

@app.get("/api/conversations")
def list_conversations(user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    convs = (db.query(dbmod.Conversation).filter_by(user_id=user.id)
             .order_by(dbmod.Conversation.updated_at.desc()).all())
    return {"conversations": [conversation_dict(db, c) for c in convs]}

@app.get("/api/conversations/{conv_id}")
def get_conversation(conv_id: int, user: dbmod.User = Depends(current_user),
                     db: Session = Depends(dbmod.get_db)):
    conv = db.query(dbmod.Conversation).filter_by(id=conv_id, user_id=user.id).first()
    if not conv: raise HTTPException(404, "Conversation not found")
    return conversation_dict(db, conv, with_messages=True)

@app.delete("/api/conversations/{conv_id}")
def delete_conversation(conv_id: int, user: dbmod.User = Depends(current_user),
                        db: Session = Depends(dbmod.get_db)):
    conv = db.query(dbmod.Conversation).filter_by(id=conv_id, user_id=user.id).first()
    if not conv: raise HTTPException(404, "Conversation not found")
    db.delete(conv); db.commit()
    return {"ok": True}

# ---------------- exam / quiz ----------------
class QuizIn(BaseModel):
    count: int = 10
    topic: str = ""
    document_ids: Optional[list[int]] = None

@app.post("/api/quiz/generate")
def quiz_generate(body: QuizIn, user: dbmod.User = Depends(current_user),
                  db: Session = Depends(dbmod.get_db)):
    rate_limit(f"quiz:{user.id}", limit=30)
    q = db.query(dbmod.DocumentChunk).filter_by(user_id=user.id)
    if body.document_ids:
        q = q.filter(dbmod.DocumentChunk.document_id.in_(body.document_ids))
    chunks = q.order_by(dbmod.DocumentChunk.document_id, dbmod.DocumentChunk.chunk_index).all()
    if not chunks:
        raise HTTPException(422, "No indexed documents yet. Upload a PDF first, then generate a quiz.")
    if body.topic.strip():
        results, _ = retrieve(user.id, body.topic, top_k=min(12, len(chunks)),
                              document_ids=body.document_ids or None, method="hybrid")
        sources = [{"filename": r["filename"], "page": r["page"], "text": r["text"]} for r in results]
    else:
        step = max(1, len(chunks) // 16)
        picked = chunks[::step][:16]
        sources = [{"filename": c.filename, "page": c.page, "text": c.text} for c in picked]
    prefs = user_settings(db, user.id)
    questions, provider, model = generate_quiz(sources, count=body.count,
                                               topic=body.topic.strip(), model=prefs["llm_model"])
    if not questions:
        raise HTTPException(422, "Could not build a quiz from these documents yet. Try a longer document.")
    return {"questions": questions, "count": len(questions), "provider": provider, "model": model}

# ---------------- semantic search ----------------
class SearchIn(BaseModel):
    query: str; top_k: int = 10
    document_ids: Optional[list[int]] = None
    page: Optional[int] = None
    retrieval_method: str = "dense"; rerank: bool = False

@app.post("/api/search")
def search(body: SearchIn, user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    rate_limit(f"search:{user.id}", limit=120)
    prefs = user_settings(db, user.id)
    results, retrieval_ms = retrieve(user.id, body.query, top_k=body.top_k,
                                     document_ids=body.document_ids or None, page=body.page,
                                     method=body.retrieval_method, rerank=body.rerank,
                                     embedding_model=prefs["embedding_model"])
    log_usage(db, user.id, "search", retrieval_ms=retrieval_ms)
    return {"query": body.query, "retrieval_ms": round(retrieval_ms, 2),
            "retrieval_method": body.retrieval_method,
            "rerank_method": RERANK_METHOD_NAME if body.rerank else None,
            "results": [{**source_dict(r), "text": r["text"]} for r in results]}

# ---------------- research assistant ----------------
RESEARCH_KINDS = {"summary", "key_findings", "objectives", "methodology", "limitations",
                  "research_gaps", "conclusions", "study_notes", "qa_pairs"}
KIND_INSTRUCTIONS = {
    "summary": "Write a structured summary of this document.",
    "key_findings": "Extract the key findings with their reported values.",
    "objectives": "Identify the research objectives.",
    "methodology": "Describe the methodology (data, model, setup).",
    "limitations": "Extract the stated limitations.",
    "research_gaps": "Identify research gaps and future-work directions.",
    "conclusions": "Extract the conclusions.",
    "study_notes": "Create concise study notes with headings and bullet points.",
    "qa_pairs": "Generate question-answer pairs a student could use to revise this document.",
}

def research_for_doc(db, user, doc, kind):
    prefs = user_settings(db, user.id)
    if kind == "summary":
        picked = extract_summary(doc)
    elif kind == "study_notes":
        picked = extract_summary(doc, 5) + extract_aspect(doc, "key_findings", 4) + extract_aspect(doc, "methodology", 3)
    elif kind == "qa_pairs":
        picked = extract_aspect(doc, "key_findings", 4) + extract_aspect(doc, "objectives", 2)
    else:
        picked = extract_aspect(doc, kind)
    if kind == "qa_pairs":
        lines = []
        for i, (sent, page) in enumerate(picked, 1):
            lines.append(f"Q{i}. What does the document report in this finding?\n"
                         f"A{i}. {sent} [{doc.filename} p.{page}]")
        fallback = "\n\n".join(lines)
    else:
        fallback = format_cited(doc, picked)
    if not fallback:
        fallback = f"No explicit {kind.replace('_', ' ')} statements were found in {doc.filename}."
    sources = [{"filename": doc.filename, "page": page, "text": sent} for sent, page in picked]
    # give Gemini broader context: first chunks of the document
    chunks = (db.query(dbmod.DocumentChunk).filter_by(document_id=doc.id)
              .order_by(dbmod.DocumentChunk.chunk_index).limit(8).all())
    context = [{"filename": c.filename, "page": c.page, "text": c.text} for c in chunks] or sources
    text, provider, model, token_count = generate_from_context(
        KIND_INSTRUCTIONS[kind], context, model=prefs["llm_model"], fallback_text=fallback)
    log_usage(db, user.id, "research", model=model, provider=provider, token_count=token_count)
    return {"document_id": doc.id, "filename": doc.filename, "kind": kind,
            "content": text, "provider": provider, "model": model,
            "evidence": [{"filename": doc.filename, "page": page, "snippet": snippet(sent)}
                         for sent, page in picked],
            "note": "Direct evidence sentences are quoted with page references; "
                    "generated interpretation is labeled by provider."}

class SummaryIn(BaseModel):
    document_id: int; kind: str = "summary"

@app.post("/api/research/summary")
def research_summary(body: SummaryIn, user: dbmod.User = Depends(current_user),
                     db: Session = Depends(dbmod.get_db)):
    if body.kind not in RESEARCH_KINDS:
        raise HTTPException(422, f"kind must be one of {sorted(RESEARCH_KINDS)}")
    doc = own_document(db, user.id, body.document_id)
    return research_for_doc(db, user, doc, body.kind)

@app.post("/api/research/extract-findings")
def research_findings(body: SummaryIn, user: dbmod.User = Depends(current_user),
                      db: Session = Depends(dbmod.get_db)):
    doc = own_document(db, user.id, body.document_id)
    return research_for_doc(db, user, doc, "key_findings")

class CompareIn(BaseModel):
    document_ids: list[int]

@app.post("/api/research/compare")
def research_compare(body: CompareIn, user: dbmod.User = Depends(current_user),
                     db: Session = Depends(dbmod.get_db)):
    if len(body.document_ids) < 2: raise HTTPException(422, "Provide at least two document_ids")
    docs = [own_document(db, user.id, i) for i in body.document_ids]
    aspects = ["objectives", "methodology", "key_findings", "limitations", "conclusions"]
    rows = []
    for aspect in aspects:
        row = {"aspect": aspect, "values": []}
        for doc in docs:
            picked = extract_aspect(doc, aspect, max_sentences=3)
            row["values"].append({
                "document_id": doc.id, "filename": doc.filename,
                "text": " ".join(s for s, _ in picked) or "Not explicitly stated.",
                "pages": sorted({p for _, p in picked}),
                "evidence": [{"page": p, "snippet": snippet(s)} for s, p in picked]})
        rows.append(row)
    log_usage(db, user.id, "research", provider="extractive-fallback")
    return {"documents": [{"id": d.id, "filename": d.filename} for d in docs],
            "comparison_table": rows, "provider": "extractive-fallback"}

# ---------------- analytics (real data only) ----------------
@app.get("/api/analytics/overview")
def analytics_overview(user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    docs = db.query(dbmod.Document).filter_by(user_id=user.id).all()
    convs = (db.query(dbmod.Conversation).filter_by(user_id=user.id)
             .order_by(dbmod.Conversation.updated_at.desc()).limit(5).all())
    questions = db.query(dbmod.Message).filter_by(user_id=user.id, role="user").count()
    status_counts = Counter(d.status for d in docs)
    recent_docs = sorted(docs, key=lambda d: d.created_at or datetime.min.replace(tzinfo=timezone.utc), reverse=True)[:5]
    return {"total_documents": len(docs),
            "indexed_documents": status_counts.get("indexed", 0),
            "total_chunks": sum(d.chunk_count for d in docs),
            "questions_asked": questions,
            "conversations": db.query(dbmod.Conversation).filter_by(user_id=user.id).count(),
            "storage_bytes": sum(d.file_size for d in docs),
            "status_counts": dict(status_counts),
            "recent_documents": [doc_dict(d) for d in recent_docs],
            "recent_conversations": [conversation_dict(db, c) for c in convs]}

@app.get("/api/analytics/performance")
def analytics_performance(user: dbmod.User = Depends(current_user), db: Session = Depends(dbmod.get_db)):
    events = db.query(dbmod.UsageEvent).filter_by(user_id=user.id).all()
    def avg(values):
        vals = [v for v in values if v is not None]
        return round(sum(vals) / len(vals), 2) if vals else None
    today = datetime.now(timezone.utc).date()
    per_day = {str(today - timedelta(days=i)): 0 for i in range(13, -1, -1)}
    for e in events:
        if e.event_type == "chat" and e.created_at:
            day = str(e.created_at.date())
            if day in per_day: per_day[day] += 1
    uploads_per_day = {str(today - timedelta(days=i)): 0 for i in range(13, -1, -1)}
    for d in db.query(dbmod.Document).filter_by(user_id=user.id).all():
        if d.created_at and str(d.created_at.date()) in uploads_per_day:
            uploads_per_day[str(d.created_at.date())] += 1
    return {"avg_retrieval_ms": avg([e.retrieval_ms for e in events]),
            "avg_response_ms": avg([e.response_ms for e in events]),
            "avg_processing_ms": avg([e.processing_ms for e in events]),
            "questions_per_day": [{"date": k, "count": v} for k, v in per_day.items()],
            "uploads_per_day": [{"date": k, "count": v} for k, v in uploads_per_day.items()],
            "model_usage": dict(Counter(e.model for e in events if e.model)),
            "provider_usage": dict(Counter(e.provider for e in events if e.provider)),
            "total_tokens": sum(e.token_count or 0 for e in events) or None,
            "event_counts": dict(Counter(e.event_type for e in events))}

from .routes_experiments import router as experiments_router
app.include_router(experiments_router)


# ---------------- serve built frontend (single-origin deployment, e.g. HF Space) ----------------
_frontend_dist = _os.environ.get("FRONTEND_DIST", "")
if _frontend_dist and _os.path.isdir(_frontend_dist):
    _assets = _os.path.join(_frontend_dist, "assets")
    if _os.path.isdir(_assets):
        app.mount("/assets", StaticFiles(directory=_assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str):
        if full_path.startswith(("api/", "docs", "openapi.json", "redoc")):
            return PlainTextResponse("Not found", status_code=404)
        candidate = _os.path.join(_frontend_dist, full_path)
        if full_path and _os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(_os.path.join(_frontend_dist, "index.html"))

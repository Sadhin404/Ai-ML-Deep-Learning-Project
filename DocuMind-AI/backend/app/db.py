import json
from datetime import datetime, timezone
from sqlalchemy import (Column, Integer, String, Text, Float, Boolean, DateTime,
                        ForeignKey, create_engine, Index)
from sqlalchemy.orm import declarative_base, relationship, sessionmaker
from .config import get_settings

def utcnow(): return datetime.now(timezone.utc)
Base = declarative_base()

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    name = Column(String(255), default="")
    password_hash = Column(String(512), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)

class Document(Base):
    __tablename__ = "documents"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    filename = Column(String(512), nullable=False)
    file_type = Column(String(16), nullable=False)
    file_size = Column(Integer, default=0)
    sha256 = Column(String(64), index=True)
    stored_path = Column(String(1024), default="")
    status = Column(String(32), default="uploaded", index=True)  # uploaded|processing|indexed|failed|needs_ocr
    progress = Column(Integer, default=0)
    page_count = Column(Integer, default=0)
    chunk_count = Column(Integer, default=0)
    processing_ms = Column(Float, nullable=True)
    error = Column(Text, nullable=True)
    chunking_strategy = Column(String(32), default="overlapping")
    chunk_size = Column(Integer, default=900)
    chunk_overlap = Column(Integer, default=150)
    embedding_model = Column(String(255), default="")
    embedding_backend = Column(String(64), default="")
    pages_json = Column(Text, default="[]")   # [{page, text}] extracted page text
    metadata_json = Column(Text, default="{}")
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    chunks = relationship("DocumentChunk", cascade="all, delete-orphan", backref="document")

    @property
    def pages(self):
        try: return json.loads(self.pages_json or "[]")
        except Exception: return []
    @property
    def metadata_dict(self):
        try: return json.loads(self.metadata_json or "{}")
        except Exception: return {}

class DocumentChunk(Base):
    __tablename__ = "document_chunks"
    id = Column(String(128), primary_key=True)  # stable: doc{doc_id}-chunk{index}
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id = Column(Integer, index=True, nullable=False)
    filename = Column(String(512), default="")
    page = Column(Integer, default=1)
    chunk_index = Column(Integer, default=0)
    text = Column(Text, nullable=False)
    embedding_model = Column(String(255), default="")
    created_at = Column(DateTime(timezone=True), default=utcnow)

class Conversation(Base):
    __tablename__ = "conversations"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    title = Column(String(512), default="New conversation")
    document_ids_json = Column(Text, default="[]")
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    messages = relationship("Message", cascade="all, delete-orphan", backref="conversation",
                            order_by="Message.id")

class Message(Base):
    __tablename__ = "messages"
    id = Column(Integer, primary_key=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id = Column(Integer, index=True, nullable=False)
    role = Column(String(16), nullable=False)  # user|assistant
    content = Column(Text, nullable=False)
    provider = Column(String(64), nullable=True)
    model = Column(String(255), nullable=True)
    grounded = Column(Boolean, nullable=True)
    retrieval_ms = Column(Float, nullable=True)
    response_ms = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    sources = relationship("Source", cascade="all, delete-orphan", backref="message", order_by="Source.id")

class Source(Base):
    __tablename__ = "sources"
    id = Column(Integer, primary_key=True)
    message_id = Column(Integer, ForeignKey("messages.id", ondelete="CASCADE"), index=True, nullable=False)
    document_id = Column(Integer, nullable=True)
    filename = Column(String(512), default="")
    page = Column(Integer, default=1)
    chunk_id = Column(String(128), default="")
    chunk_index = Column(Integer, default=0)
    snippet = Column(Text, default="")
    score = Column(Float, default=0.0)

class Experiment(Base):
    __tablename__ = "experiments"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name = Column(String(512), default="Experiment")
    kind = Column(String(32), default="experiment")  # experiment|evaluation
    dataset_id = Column(Integer, nullable=True)
    dataset_version = Column(String(64), default="")
    config_json = Column(Text, default="{}")
    metrics_json = Column(Text, default="{}")
    status = Column(String(32), default="completed")
    error = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    results = relationship("ExperimentResult", cascade="all, delete-orphan", backref="experiment", order_by="ExperimentResult.id")

class ExperimentResult(Base):
    __tablename__ = "experiment_results"
    id = Column(Integer, primary_key=True)
    experiment_id = Column(Integer, ForeignKey("experiments.id", ondelete="CASCADE"), index=True, nullable=False)
    config_json = Column(Text, default="{}")
    metrics_json = Column(Text, default="{}")
    latency_ms = Column(Float, nullable=True)
    error = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

class EvaluationDataset(Base):
    __tablename__ = "evaluation_datasets"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name = Column(String(512), default="Dataset")
    version = Column(String(64), default="1")
    is_synthetic = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    questions = relationship("EvaluationQuestion", cascade="all, delete-orphan", backref="dataset", order_by="EvaluationQuestion.id")

class EvaluationQuestion(Base):
    __tablename__ = "evaluation_questions"
    id = Column(Integer, primary_key=True)
    dataset_id = Column(Integer, ForeignKey("evaluation_datasets.id", ondelete="CASCADE"), index=True, nullable=False)
    question = Column(Text, nullable=False)
    reference_answer = Column(Text, default="")
    expected_document_id = Column(Integer, nullable=True)
    expected_document_name = Column(String(512), default="")
    expected_pages_json = Column(Text, default="[]")
    relevant_evidence = Column(Text, default="")

class UserSettings(Base):
    __tablename__ = "user_settings"
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    settings_json = Column(Text, default="{}")

class UsageEvent(Base):
    __tablename__ = "usage_events"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, index=True, nullable=False)
    event_type = Column(String(64), index=True)  # chat|search|upload|research|experiment|evaluation
    model = Column(String(255), nullable=True)
    provider = Column(String(64), nullable=True)
    retrieval_ms = Column(Float, nullable=True)
    response_ms = Column(Float, nullable=True)
    processing_ms = Column(Float, nullable=True)
    token_count = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

_engine = None
_Session = None

def init_db():
    global _engine, _Session
    s = get_settings()
    s.data_dir.mkdir(parents=True, exist_ok=True)
    (s.data_dir / "uploads").mkdir(parents=True, exist_ok=True)
    connect_args = {"check_same_thread": False} if s.database_url.startswith("sqlite") else {}
    _engine = create_engine(s.database_url, connect_args=connect_args)
    Base.metadata.create_all(_engine)
    _Session = sessionmaker(bind=_engine, autoflush=False, expire_on_commit=False)
    return _engine

def get_db():
    if _Session is None: init_db()
    db = _Session()
    try: yield db
    finally: db.close()

def session_factory():
    if _Session is None: init_db()
    return _Session

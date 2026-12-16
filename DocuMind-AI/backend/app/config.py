import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent

@dataclass
class Settings:
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    llm_provider: str = "auto"  # auto|gemini|groq|openrouter|ollama|extractive
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    openrouter_api_key: str = ""
    openrouter_model: str = "meta-llama/llama-3.3-70b-instruct:free"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.1"
    embedding_model: str = "all-MiniLM-L6-v2"
    chunk_size: int = 900
    chunk_overlap: int = 150
    max_upload_mb: int = 25
    jwt_secret: str = "dev-only-change-me"
    jwt_expire_minutes: int = 60 * 24
    database_url: str = ""
    data_dir: Path = BACKEND_DIR / "data"
    cors_origins: tuple = ("http://localhost:5173", "http://127.0.0.1:5173")

    @property
    def max_upload_bytes(self): return self.max_upload_mb * 1024 * 1024

@lru_cache
def get_settings() -> Settings:
    data_dir = Path(os.getenv("DATA_DIR", str(BACKEND_DIR / "data"))).expanduser()
    if not data_dir.is_absolute():
        data_dir = (BACKEND_DIR / data_dir).resolve()
    db_url = os.getenv("DATABASE_URL", "")
    if not db_url:
        db_url = f"sqlite:///{data_dir / 'documind.db'}"
    origins = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return Settings(
        gemini_api_key=os.getenv("GEMINI_API_KEY", ""),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
        llm_provider=os.getenv("LLM_PROVIDER", "auto").lower(),
        groq_api_key=os.getenv("GROQ_API_KEY", ""),
        groq_model=os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"),
        openrouter_api_key=os.getenv("OPENROUTER_API_KEY", ""),
        openrouter_model=os.getenv("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free"),
        ollama_base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434"),
        ollama_model=os.getenv("OLLAMA_MODEL", "llama3.1"),
        embedding_model=os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2"),
        chunk_size=int(os.getenv("CHUNK_SIZE", "900")),
        chunk_overlap=int(os.getenv("CHUNK_OVERLAP", "150")),
        max_upload_mb=int(os.getenv("MAX_UPLOAD_MB", "25")),
        jwt_secret=os.getenv("JWT_SECRET", "dev-only-change-me"),
        jwt_expire_minutes=int(os.getenv("JWT_EXPIRE_MINUTES", str(60*24))),
        database_url=db_url,
        data_dir=data_dir,
        cors_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
    )

EMBEDDING_MODELS = ["all-MiniLM-L6-v2", "all-mpnet-base-v2", "BAAI/bge-small-en-v1.5"]
LLM_MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-4-hydrogen"]

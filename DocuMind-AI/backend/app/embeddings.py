"""Embedding provider abstraction.

SentenceTransformerEmbedder is used when sentence_transformers is importable
(see requirements-ml.txt). Otherwise HashingEmbedder — a deterministic
384-dim token-hashing embedder — is used and is ALWAYS reported as a fallback
(/api/health, settings, document.embedding_backend). It is never presented
as the transformer model.
"""
import hashlib, math, random
from collections import Counter
from .textutil import tokens

try:
    from sentence_transformers import SentenceTransformer  # type: ignore
    _ST_AVAILABLE = True
except Exception:
    SentenceTransformer = None
    _ST_AVAILABLE = False

class HashingEmbedder:
    backend = "hashing-fallback"
    dim = 384
    def __init__(self, requested_model: str = ""):
        self.requested_model = requested_model
        self.model_id = "hashing-384-fallback"
    _token_vec_cache = {}
    def _token_vec(self, gram):
        vec = self._token_vec_cache.get(gram)
        if vec is None:
            seed = int(hashlib.md5(gram.encode()).hexdigest(), 16)
            rng = random.Random(seed)
            vec = [rng.gauss(0, 1) for _ in range(self.dim)]
            if len(self._token_vec_cache) < 50000:
                self._token_vec_cache[gram] = vec
        return vec
    def embed(self, texts):
        # Deterministic random-projection (random indexing) embeddings:
        # shared tokens => high cosine, unrelated text => cosine ~0.
        out = []
        for text in texts:
            vec = [0.0] * self.dim
            toks = tokens(text)
            grams = list(toks) + [f"{a} {b}" for a, b in zip(toks, toks[1:])]
            for gram, count in Counter(grams).items():
                weight = 1.0 + math.log(count)
                if " " in gram: weight *= 0.5
                tv = self._token_vec(gram)
                for i in range(self.dim):
                    vec[i] += weight * tv[i]
            norm = math.sqrt(sum(v*v for v in vec)) or 1.0
            out.append([v / norm for v in vec])
        return out
    def embed_one(self, text): return self.embed([text])[0]

class SentenceTransformerEmbedder:
    backend = "sentence-transformers"
    def __init__(self, model_name: str):
        self.requested_model = model_name
        self.model_id = model_name
        self._model = SentenceTransformer(model_name)
        self.dim = int(self._model.get_sentence_embedding_dimension())
    def embed(self, texts):
        vecs = self._model.encode(list(texts), normalize_embeddings=True)
        return [list(map(float, v)) for v in vecs]
    def embed_one(self, text): return self.embed([text])[0]

_cache = {}

def get_embedder(model_name: str):
    """Return embedder for model_name, falling back (labeled) if ST missing/fails."""
    if model_name in _cache: return _cache[model_name]
    embedder = None
    if _ST_AVAILABLE:
        try: embedder = SentenceTransformerEmbedder(model_name)
        except Exception: embedder = None
    if embedder is None:
        embedder = HashingEmbedder(requested_model=model_name)
    _cache[model_name] = embedder
    return embedder

def embedding_backend_name() -> str:
    return "sentence-transformers" if _ST_AVAILABLE else "hashing-fallback"

import math, re
from collections import Counter

STOPWORDS = set("""a an the and or of to in is are was were be been being for on with as by at from
this that these those it its into about over under between what which who whom how when where why
do does did can could should would may might will shall i you he she we they me him her us them my
your his our their not no yes if then than so such only also very more most other some any each""".split())

TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9\-']*|[\u0980-\u09ff]+")  # English + Bangla words

def _stem(t: str) -> str:
    if len(t) > 4 and t.endswith("ies"): t = t[:-3] + "y"
    elif len(t) > 5 and t.endswith("ing"): t = t[:-3]
    elif len(t) > 4 and t.endswith("ed"): t = t[:-2]
    elif len(t) > 3 and t.endswith("es"): t = t[:-2]
    elif len(t) > 3 and t.endswith("s"): t = t[:-1]
    if len(t) > 4 and t.endswith("e"): t = t[:-1]
    return t

def tokens(text: str, keep_stopwords=False):
    raw = TOKEN_RE.findall((text or "").lower())
    toks = []
    for t in raw:
        toks.append(t)
        if "-" in t: toks.extend(p for p in t.split("-") if p)
    if keep_stopwords: return toks
    return [(_stem(t) if t.isascii() else t) for t in toks if t not in STOPWORDS and len(t) > 1]

def split_sentences(text: str):
    text = re.sub(r"\s+", " ", text or "").strip()
    if not text: return []
    parts = re.split(r"(?<=[.!?\u0964])\s+", text)
    return [p.strip() for p in parts if len(p.strip()) > 15]

def cosine(a, b) -> float:
    if not a or not b: return 0.0
    dot = sum(x*y for x, y in zip(a, b))
    na = math.sqrt(sum(x*x for x in a)); nb = math.sqrt(sum(y*y for y in b))
    if na == 0 or nb == 0: return 0.0
    return dot / (na * nb)

def token_overlap_ratio(text: str, reference: str) -> float:
    """Fraction of content tokens in text that appear in reference."""
    t = set(tokens(text)); r = set(tokens(reference))
    if not t: return 0.0
    return len(t & r) / len(t)

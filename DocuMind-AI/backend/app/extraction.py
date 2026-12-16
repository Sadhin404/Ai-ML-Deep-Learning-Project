"""Text extraction. Returns (pages, metadata); pages = [{page, text}].
DOCX/TXT have no true pages: pseudo-pages of ~3000 chars (noted in metadata)."""
import io

class ExtractionError(Exception): pass

PSEUDO_PAGE_CHARS = 3000

def _pseudo_pages(paragraphs):
    pages, current, length = [], [], 0
    for para in paragraphs:
        para = para.strip()
        if not para: continue
        if current and length + len(para) > PSEUDO_PAGE_CHARS:
            pages.append("\n".join(current)); current, length = [], 0
        current.append(para); length += len(para)
    if current: pages.append("\n".join(current))
    return [{"page": i + 1, "text": t} for i, t in enumerate(pages)]

def extract_pdf(data: bytes):
    try:
        import fitz
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as e:
        raise ExtractionError(f"Could not open PDF (corrupted?): {e}")
    pages = []
    for i, page in enumerate(doc):
        pages.append({"page": i + 1, "text": page.get_text("text") or ""})
    meta = {"page_source": "pdf-pages", "pdf_metadata": {k: v for k, v in (doc.metadata or {}).items() if v}}
    doc.close()
    return pages, meta

def extract_docx(data: bytes):
    try:
        from docx import Document as DocxDocument
        doc = DocxDocument(io.BytesIO(data))
    except Exception as e:
        raise ExtractionError(f"Could not open DOCX (corrupted?): {e}")
    paras = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            paras.append(" | ".join(c.text for c in row.cells))
    return _pseudo_pages(paras), {"page_source": "pseudo-pages (~3000 chars each; DOCX has no fixed pages)"}

def extract_txt(data: bytes):
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        text = data.decode("utf-8", errors="replace")
    return _pseudo_pages(text.split("\n")), {"page_source": "pseudo-pages (~3000 chars each)"}

def extract(file_type: str, data: bytes):
    if file_type == "pdf": return extract_pdf(data)
    if file_type == "docx": return extract_docx(data)
    if file_type == "txt": return extract_txt(data)
    raise ExtractionError(f"Unsupported file type: {file_type}")

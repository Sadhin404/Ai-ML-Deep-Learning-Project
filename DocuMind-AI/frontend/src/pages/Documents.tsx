import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, FileText, Loader2, MessageSquareText, RefreshCw, Trash2, UploadCloud, X } from 'lucide-react';
import { api, asList, fmtBytes, fmtDate, fmtMs } from '../api';
import { CHUNKING, EMBEDDING_MODELS, type Doc } from '../types';
import { useAdvanced } from '../simpleMode';
import { EmptyState, ErrorState, PageHeader, Skeletons, StatusChip, useToast } from '../components/ui';
import { usePdf } from '../components/PdfViewer';

const MAX_MB = 50;
const OK = ['pdf', 'docx', 'txt'];

export default function Documents() {
  const { toast } = useToast();
  const { openPdf } = usePdf();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [advanced] = useAdvanced();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [strategy, setStrategy] = useState('overlapping');
  const [chunkSize, setChunkSize] = useState(800);
  const [overlap, setOverlap] = useState(120);
  const [embedding, setEmbedding] = useState(EMBEDDING_MODELS[0]);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { setDocs(asList(await api('/api/documents'), 'documents')); setError(''); }
    catch (e: any) { setError(e?.message || 'Could not load documents.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Poll while anything is still processing so "indexed" appears without refresh.
  useEffect(() => {
    const busy = docs.some((d) => ['processing', 'pending', 'queued', 'extracting', 'embedding', 'indexing', 'uploading'].includes((d.status || '').toLowerCase()));
    if (!busy) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [docs, load]);

  const addFiles = (list: FileList | File[]) => {
    const picked = Array.from(list);
    const valid: File[] = [];
    for (const f of picked) {
      const ext = f.name.split('.').pop()?.toLowerCase() || '';
      if (!OK.includes(ext)) { toast(`"${f.name}" is not supported — upload PDF, DOCX or TXT.`, 'err'); continue; }
      if (f.size === 0) { toast(`"${f.name}" is empty.`, 'err'); continue; }
      if (f.size > MAX_MB * 1024 * 1024) { toast(`"${f.name}" exceeds the ${MAX_MB} MB limit.`, 'err'); continue; }
      valid.push(f);
    }
    setFiles((prev) => [...prev, ...valid.filter((f) => !prev.some((p) => p.name === f.name && p.size === f.size))]);
  };

  const upload = async () => {
    if (!files.length) return;
    setUploading(true);
    try {
      const form = new FormData();
      files.forEach((f) => form.append('files', f));
      form.append('chunking_strategy', strategy);
      form.append('chunk_size', String(chunkSize));
      form.append('chunk_overlap', String(overlap));
      form.append('embedding_model', embedding);
      const res = await api('/api/documents/upload', { form });
      const created = asList<Doc>(res, 'documents');
      toast(created.length ? `${created.length} document(s) uploaded — indexing in progress.` : 'Upload complete.');
      setFiles([]);
      await load();
    } catch (e: any) { toast(e?.message || 'Upload failed.', 'err'); }
    finally { setUploading(false); }
  };

  const remove = async (d: Doc) => {
    if (!confirm(`Delete "${d.filename}"?`)) return;
    try { await api(`/api/documents/${d.id}`, { method: 'DELETE' }); toast('Document deleted.'); load(); }
    catch (e: any) { toast(e?.message || 'Delete failed.', 'err'); }
  };
  const reindex = async (d: Doc) => {
    try { await api(`/api/documents/${d.id}/reindex`, { method: 'POST' }); toast(`Re-indexing "${d.filename}"…`); load(); }
    catch (e: any) { toast(e?.message || 'Re-index failed.', 'err'); }
  };

  return (
    <div>
      <PageHeader title="Documents" sub={advanced ? "Upload PDFs, DOCX or TXT files. They are extracted, chunked and embedded for grounded question answering." : "All your uploaded documents live here. Upload a PDF, then ask questions in Chat."}
        action={<Link className="btn btn-primary" to="/app/chat"><MessageSquareText size={15} /> Ask questions</Link>} />

      <section className="glass p-5 sm:p-6">
        <div className={`dropzone grid place-items-center px-4 py-9 text-center ${drag ? 'drag' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}>
          <UploadCloud size={34} style={{ color: 'var(--accent)' }} />
          <p className="mt-2.5 font-bold">Drag & drop documents here</p>
          <p className="muted mt-1 text-sm">PDF, DOCX or TXT · up to {MAX_MB} MB each · multiple files supported</p>
          <button className="btn mt-4" onClick={() => inputRef.current?.click()}>Browse files</button>
          <input ref={inputRef} type="file" accept=".pdf,.docx,.txt" multiple className="hidden"
            onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
        </div>

        {files.length > 0 && (
          <ul className="mt-4 grid gap-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="glass2 flex items-center gap-3 px-3.5 py-2.5 text-sm">
                <FileText size={16} style={{ color: 'var(--accent2)' }} />
                <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
                <span className="muted text-xs">{fmtBytes(f.size)}</span>
                <button aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={15} /></button>
              </li>
            ))}
          </ul>
        )}

        {advanced && <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label">Chunking strategy</label>
            <select className="input" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
              {CHUNKING.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select></div>
          <div><label className="label">Chunk size (chars)</label>
            <input className="input" type="number" min={100} max={8000} step={50} value={chunkSize} onChange={(e) => setChunkSize(Number(e.target.value))} /></div>
          <div><label className="label">Chunk overlap</label>
            <input className="input" type="number" min={0} max={2000} step={10} value={overlap} onChange={(e) => setOverlap(Number(e.target.value))} /></div>
          <div><label className="label">Embedding model</label>
            <select className="input" value={embedding} onChange={(e) => setEmbedding(e.target.value)}>
              {EMBEDDING_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select></div>
        </div>}
        <button className="btn btn-primary mt-5" disabled={!files.length || uploading} onClick={upload}>
          {uploading ? <Loader2 className="spin" size={16} /> : <UploadCloud size={16} />}
          {uploading ? 'Uploading…' : `Upload ${files.length ? `${files.length} file(s)` : ''}`}
        </button>
        {advanced && <p className="muted mt-3 text-xs">Scanned PDFs without extractable text are flagged as needing OCR — they are never silently marked as indexed.</p>}
      </section>

      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold">Your library {docs.length > 0 && <span className="muted font-medium">({docs.length})</span>}</h2>
          <button className="btn btn-sm" onClick={load}><RefreshCw size={14} /> Refresh</button>
        </div>
        {loading ? <Skeletons /> : error ? <ErrorState message={error} onRetry={load} />
          : docs.length === 0 ? <EmptyState title="No documents yet" hint="Upload a PDF above, then ask questions about it in Chat." />
          : (
            <div className="glass overflow-x-auto">
              <table className="table min-w-[760px]">
                <thead><tr><th>Document</th>{advanced ? <><th>Status</th><th>Pages</th><th>Chunks</th><th>Size</th></> : <th>Status</th>}<th>Uploaded</th><th className="text-right">Actions</th></tr></thead>
                <tbody>
                  {docs.map((d) => (
                    <tr key={String(d.id)}>
                      <td>
                        <div className="flex items-start gap-2.5">
                          <FileText size={17} className="mt-0.5 flex-none" style={{ color: 'var(--accent2)' }} />
                          <div className="min-w-0">
                            <div className="max-w-[300px] truncate font-semibold" title={d.filename}>{d.filename}</div>
                            <div className="muted text-xs uppercase">{advanced ? `${d.file_type || d.filename.split('.').pop()}${d.processing_ms != null ? ` · processed in ${fmtMs(d.processing_ms)}` : ''}` : 'PDF'}</div>
                            {d.error && <div className="mt-1 max-w-[320px] text-xs font-medium" style={{ color: 'var(--bad)' }}>{String(d.error)}</div>}
                            {(d.status || '').toLowerCase().includes('ocr') && <div className="mt-1 text-xs font-medium" style={{ color: 'var(--warn)' }}>Little or no extractable text — this looks like a scanned document and needs OCR before it can be searched.</div>}
                          </div>
                        </div>
                      </td>
                      <td>
                        {advanced ? <StatusChip status={d.status} /> : <span className="chip" style={{ color: 'var(--good)' }}>{['indexed','ready','completed','done'].includes((d.status||'').toLowerCase()) ? 'PDF uploaded ✓' : 'Uploading…'}</span>}
                        {d.progress != null && !['indexed', 'ready', 'completed'].includes((d.status || '').toLowerCase()) && (
                          <div className="progress mt-2 w-24"><div style={{ width: `${Math.min(100, Math.max(0, Number(d.progress) <= 1 ? Number(d.progress) * 100 : Number(d.progress)))}%` }} /></div>
                        )}
                      </td>
                      {advanced && <><td>{d.pages ?? '—'}</td><td>{d.chunk_count ?? '—'}</td><td>{fmtBytes(d.file_size)}</td></>}<td className="whitespace-nowrap">{fmtDate(d.created_at)}</td>
                      <td>
                        <div className="flex justify-end gap-1.5">
                          <button className="btn btn-sm" title="Open viewer" onClick={() => openPdf(d.id, d.filename, 1)}><Eye size={14} /> View</button>
                          {advanced && <button className="btn btn-sm" title="Re-index" onClick={() => reindex(d)}><RefreshCw size={14} /></button>}
                          <button className="btn btn-sm btn-danger" title="Delete" onClick={() => remove(d)}><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
    </div>
  );
}

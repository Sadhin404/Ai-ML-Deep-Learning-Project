import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Loader2, Search as SearchIcon } from 'lucide-react';
import { api, asList, fmtScore } from '../api';
import type { Doc, Source } from '../types';
import { EmptyState, PageHeader, useToast } from '../components/ui';
import { usePdf } from '../components/PdfViewer';

export default function Search() {
  const { toast } = useToast();
  const { openPdf } = usePdf();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [query, setQuery] = useState('');
  const [topK, setTopK] = useState(5);
  const [docId, setDocId] = useState('');
  const [results, setResults] = useState<Source[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api('/api/documents').then((d) => setDocs(asList(d, 'documents'))).catch(() => {}); }, []);

  const run = async () => {
    if (!query.trim()) return;
    setBusy(true);
    try {
      const res = await api('/api/search', {
        body: { query: query.trim(), top_k: topK, document_ids: docId ? [isNaN(Number(docId)) ? docId : Number(docId)] : null },
      });
      setResults(asList<Source>(res, 'results'));
    } catch (e: any) { toast(e?.message || 'Search failed.', 'err'); setResults([]); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title="Semantic Search" sub="Search by meaning across your indexed documents and inspect the exact retrieved passages." />
      <section className="glass p-5">
        <form className="grid gap-3 md:grid-cols-[1fr_200px_110px_auto]" onSubmit={(e) => { e.preventDefault(); run(); }}>
          <input className="input" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. How was the dataset split for training and testing?" />
          <select className="input" value={docId} onChange={(e) => setDocId(e.target.value)}>
            <option value="">All documents</option>
            {docs.map((d) => <option key={String(d.id)} value={String(d.id)}>{d.filename}</option>)}
          </select>
          <select className="input" value={topK} onChange={(e) => setTopK(Number(e.target.value))} aria-label="Top-K">
            {[3, 5, 8, 10, 20].map((k) => <option key={k} value={k}>Top {k}</option>)}
          </select>
          <button className="btn btn-primary" disabled={busy || !query.trim()}>
            {busy ? <Loader2 className="spin" size={15} /> : <SearchIcon size={15} />} Search
          </button>
        </form>
      </section>

      <section className="mt-5 grid gap-3.5">
        {busy && <p className="muted flex items-center gap-2 text-sm"><Loader2 className="spin" size={16} /> Searching the vector index…</p>}
        {results !== null && !busy && results.length === 0 && (
          <EmptyState title="No passages found" hint={docs.length === 0 ? 'Upload and index a document first.' : 'Try a different phrasing, or check that the document finished indexing.'}
            action={docs.length === 0 ? <Link className="btn btn-primary" to="/app/documents">Go to Documents</Link> : undefined} />
        )}
        {results?.map((r, i) => {
          const pct = r.score == null ? null : Math.min(100, Math.max(0, Number(r.score) <= 1 ? Number(r.score) * 100 : Number(r.score)));
          return (
            <article key={i} className="glass p-5">
              <div className="flex flex-wrap items-center gap-2">
                <button className="chip" style={{ color: 'var(--accent2)' }} title="Open cited page"
                  onClick={() => r.document_id != null && openPdf(r.document_id, r.filename || 'document.pdf', r.page || 1)}>
                  <FileText size={12} /> {r.filename}{r.page ? ` · p.${r.page}` : ''}{r.chunk_index != null ? ` · chunk ${r.chunk_index}` : ''}
                </button>
                {pct !== null && (
                  <span className="flex min-w-[170px] flex-1 items-center gap-2 sm:max-w-[260px]">
                    <span className="progress flex-1"><div style={{ width: `${pct}%` }} /></span>
                    <span className="text-xs font-bold" style={{ color: 'var(--accent)' }}>{fmtScore(r.score)} similar</span>
                  </span>
                )}
                <span className="muted ml-auto text-xs font-bold">#{i + 1}</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>{r.text || r.snippet || ''}</p>
            </article>
          );
        })}
      </section>
    </div>
  );
}

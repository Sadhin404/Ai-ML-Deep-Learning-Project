import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenCheck, Columns2, Loader2 } from 'lucide-react';
import { api, asList } from '../api';
import type { Doc } from '../types';
import { EmptyState, Markdown, PageHeader, ProviderBadge, SourceChips, useToast } from '../components/ui';

const KINDS = [
  ['summary', 'Summary'], ['key_findings', 'Key findings'], ['objectives', 'Research objectives'],
  ['methodology', 'Methodology'], ['limitations', 'Limitations'], ['research_gaps', 'Research gaps'],
  ['conclusions', 'Conclusions'], ['study_notes', 'Study notes'], ['qa_pairs', 'Q&A pairs'],
] as const;

export default function Research() {
  const { toast } = useToast();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docId, setDocId] = useState('');
  const [kind, setKind] = useState<string>('summary');
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState(''); const [b, setB] = useState('');
  const [compare, setCompare] = useState<any>(null);
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    api('/api/documents').then((d) => {
      const list = asList<Doc>(d, 'documents'); setDocs(list);
      if (list[0]) { setDocId(String(list[0].id)); setA(String(list[0].id)); }
      if (list[1]) setB(String(list[1].id));
    }).catch(() => {});
  }, []);

  const run = async () => {
    if (!docId) return;
    setBusy(true); setResult(null);
    try { setResult(await api('/api/research/summary', { body: { document_id: isNaN(Number(docId)) ? docId : Number(docId), kind } })); }
    catch (e: any) { toast(e?.message || 'Research request failed.', 'err'); }
    finally { setBusy(false); }
  };
  const runCompare = async () => {
    if (!a || !b || a === b) { toast('Choose two different documents to compare.', 'err'); return; }
    setComparing(true); setCompare(null);
    const conv = (v: string) => (isNaN(Number(v)) ? v : Number(v));
    try { setCompare(await api('/api/research/compare', { body: { document_ids: [conv(a), conv(b)] } })); }
    catch (e: any) { toast(e?.message || 'Comparison failed.', 'err'); }
    finally { setComparing(false); }
  };

  const docOptions = docs.map((d) => <option key={String(d.id)} value={String(d.id)}>{d.filename} ({d.status})</option>);
  const rows: any[] = compare?.rows || compare?.comparison || [];
  const compareNames: string[] = rows[0]?.documents?.map((d: any) => d.filename || `Document ${d.document_id}`) || [];

  return (
    <div>
      <PageHeader title="Research Assistant" sub="Structured analysis of your papers. Generated interpretations are labelled; claims carry page references where available." />
      {docs.length === 0 ? (
        <EmptyState title="No documents to analyse" hint="Upload and index a paper first, then generate summaries, findings and comparisons here."
          action={<Link className="btn btn-primary" to="/app/documents">Go to Documents</Link>} />
      ) : (
        <div className="grid items-start gap-4">
          <section className="glass p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-bold"><BookOpenCheck size={18} style={{ color: 'var(--accent)' }} /> Analyse a document</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-[1fr_220px_auto] md:items-end">
              <div><label className="label">Document</label>
                <select className="input" value={docId} onChange={(e) => setDocId(e.target.value)}>{docOptions}</select></div>
              <div><label className="label">Analysis type</label>
                <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
                  {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select></div>
              <button className="btn btn-primary" disabled={busy || !docId} onClick={run}>
                {busy ? <Loader2 className="spin" size={15} /> : <BookOpenCheck size={15} />} Generate
              </button>
            </div>
            {busy && <p className="muted mt-4 flex items-center gap-2 text-sm"><Loader2 className="spin" size={15} /> Reading the document and generating analysis…</p>}
            {result && (
              <article className="glass2 mt-5 px-5 py-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h3 className="font-bold">{result.title || KINDS.find(([v]) => v === kind)?.[1]}</h3>
                  <ProviderBadge provider={result.provider} model={result.model} />
                </div>
                <Markdown text={result.content || result.text || result.summary || 'No content returned.'} />
                <SourceChips sources={result.sources} />
              </article>
            )}
          </section>

          <section className="glass p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-bold"><Columns2 size={18} style={{ color: 'var(--accent)' }} /> Compare two papers</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
              <div><label className="label">Paper A</label><select className="input" value={a} onChange={(e) => setA(e.target.value)}>{docOptions}</select></div>
              <div><label className="label">Paper B</label><select className="input" value={b} onChange={(e) => setB(e.target.value)}>{docOptions}</select></div>
              <button className="btn btn-primary" disabled={comparing} onClick={runCompare}>
                {comparing ? <Loader2 className="spin" size={15} /> : <Columns2 size={15} />} Compare
              </button>
            </div>
            {comparing && <p className="muted mt-4 flex items-center gap-2 text-sm"><Loader2 className="spin" size={15} /> Comparing both papers…</p>}
            {compare && rows.length === 0 && (
              <div className="glass2 mt-5 px-5 py-4">
                <ProviderBadge provider={compare.provider} model={compare.model} />
                <Markdown text={compare.content || compare.text || compare.summary || 'The backend returned no comparison rows.'} />
                <SourceChips sources={compare.sources} />
              </div>
            )}
            {rows.length > 0 && (
              <div className="glass2 mt-5 overflow-x-auto">
                <table className="table min-w-[680px]">
                  <thead><tr><th className="w-[170px]">Aspect</th>{compareNames.map((n, i) => <th key={i}>{n}</th>)}</tr></thead>
                  <tbody>
                    {rows.map((row: any, i: number) => (
                      <tr key={i}>
                        <td className="font-bold">{row.aspect || row.label || `Aspect ${i + 1}`}</td>
                        {(row.documents || []).map((d: any, j: number) => (
                          <td key={j}>
                            <Markdown text={d.text || d.content || '—'} />
                            {d.pages?.length > 0 && <div className="muted mt-1 text-xs font-semibold">Pages: {d.pages.join(', ')}</div>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-4 py-3"><ProviderBadge provider={compare.provider} model={compare.model} /></div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

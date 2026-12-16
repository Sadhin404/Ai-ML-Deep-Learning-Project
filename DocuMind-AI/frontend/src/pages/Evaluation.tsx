import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Loader2, Play, Plus, Upload } from 'lucide-react';
import { api, asList, fmtDate } from '../api';
import { EmptyState, PageHeader, Toggle, useToast } from '../components/ui';

const METRIC_LABELS: Record<string, string> = {
  precision_at_k: 'Precision@K', recall_at_k: 'Recall@K', mrr: 'MRR', ndcg_at_k: 'nDCG@K',
  faithfulness: 'Faithfulness', answer_relevancy: 'Answer relevancy',
  context_precision: 'Context precision', context_recall: 'Context recall',
  avg_retrieval_ms: 'Avg retrieval (ms)', avg_response_ms: 'Avg response (ms)',
};
export const fmtMetric = (v: any) => {
  const n = Number(v);
  if (isNaN(n)) return String(v ?? '—');
  return n > 0 && n <= 1 ? n.toFixed(3) : n.toFixed(n >= 100 ? 0 : 2);
};
export function MetricCards({ metrics }: { metrics: Record<string, any> }) {
  const entries = Object.entries(metrics || {}).filter(([, v]) => v !== null && typeof v !== 'object');
  if (!entries.length) return null;
  return (
    <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
      {entries.map(([k, v]) => (
        <div key={k} className="glass p-4">
          <div className="text-[22px] font-extrabold leading-none" style={{ color: 'var(--accent)' }}>{fmtMetric(v)}</div>
          <div className="muted mt-1.5 text-xs font-semibold">{METRIC_LABELS[k] || k.replace(/_/g, ' ')}</div>
        </div>
      ))}
    </div>
  );
}

export default function Evaluation() {
  const { toast } = useToast();
  const [datasets, setDatasets] = useState<any[]>([]);
  const [datasetId, setDatasetId] = useState('');
  const [topK, setTopK] = useState(5);
  const [method, setMethod] = useState('dense');
  const [rerank, setRerank] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState('');
  const [name, setName] = useState('');
  const [jsonText, setJsonText] = useState('');

  const load = useCallback(async () => {
    try {
      const list = asList(await api('/api/evaluation/datasets'), 'datasets');
      setDatasets(list);
      if (list[0] && !datasetId) setDatasetId(String(list[0].id));
    } catch { /* offline banner */ }
  }, [datasetId]);
  useEffect(() => { load(); }, []);

  const importSample = async () => {
    setBusy('sample');
    try {
      await api('/api/evaluation/dataset/sample', { method: 'POST' });
      toast('Sample evaluation dataset imported (clearly labelled synthetic data for testing).');
      await load();
    } catch (e: any) { toast(e?.message || 'Could not import the sample dataset.', 'err'); }
    finally { setBusy(''); }
  };

  const createDataset = async () => {
    let questions: any;
    try {
      const parsed = JSON.parse(jsonText);
      questions = Array.isArray(parsed) ? parsed : parsed.questions;
      if (!Array.isArray(questions) || !questions.length) throw new Error('JSON must be an array of questions, or {"questions":[...]}.');
    } catch (e: any) { toast(`Invalid dataset JSON: ${e.message}`, 'err'); return; }
    setBusy('create');
    try {
      await api('/api/evaluation/dataset', { body: { name: name.trim() || 'My evaluation dataset', questions } });
      toast('Evaluation dataset created.'); setJsonText(''); setName(''); await load();
    } catch (e: any) { toast(e?.message || 'Could not create dataset.', 'err'); }
    finally { setBusy(''); }
  };

  const run = async () => {
    if (!datasetId) { toast('Select or import a dataset first.', 'err'); return; }
    setBusy('run'); setResult(null);
    try {
      setResult(await api('/api/evaluation/run', {
        body: { dataset_id: isNaN(Number(datasetId)) ? datasetId : Number(datasetId), top_k: topK, retrieval_method: method, rerank },
      }));
    } catch (e: any) { toast(e?.message || 'Evaluation run failed.', 'err'); }
    finally { setBusy(''); }
  };

  const perQuestion: any[] = result?.per_question || result?.results || [];

  return (
    <div>
      <PageHeader title="Evaluation" sub="Reproducible RAG evaluation against a ground-truth dataset: Precision@K, Recall@K, MRR, nDCG and answer-quality metrics." />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="glass p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-bold"><ClipboardCheck size={18} style={{ color: 'var(--accent)' }} /> Datasets</h2>
          {datasets.length === 0
            ? <p className="muted mt-3 text-sm">No evaluation datasets yet. Import the labelled sample set, or paste your own ground-truth JSON below.</p>
            : <ul className="mt-3 grid gap-2">
                {datasets.map((d) => (
                  <li key={String(d.id)}>
                    <button onClick={() => setDatasetId(String(d.id))}
                      className="glass2 flex w-full items-center gap-3 px-4 py-3 text-left text-sm"
                      style={String(datasetId) === String(d.id) ? { borderColor: 'var(--accent)' } : undefined}>
                      <span className="min-w-0 flex-1"><span className="block truncate font-bold">{d.name}</span>
                        <span className="muted text-xs">{d.question_count ?? '?'} questions · {fmtDate(d.created_at)}</span></span>
                      {String(datasetId) === String(d.id) && <span className="chip" style={{ color: 'var(--accent)' }}>Selected</span>}
                    </button>
                  </li>
                ))}
              </ul>}
          <button className="btn mt-4" disabled={busy === 'sample'} onClick={importSample}>
            {busy === 'sample' ? <Loader2 className="spin" size={15} /> : <Upload size={15} />} Import sample dataset
          </button>
          <p className="muted mt-2 text-xs">The sample set is synthetic test data — it is not real-world research evidence.</p>

          <div className="mt-6">
            <label className="label">Create your own dataset</label>
            <input className="input mb-2.5" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dataset name" />
            <textarea className="input" rows={7} value={jsonText} onChange={(e) => setJsonText(e.target.value)}
              placeholder={'[{"question":"…","reference_answer":"…","expected_document":"paper.pdf","expected_pages":[3],"relevant_evidence":"…"}]'} />
            <div className="mt-2.5 flex flex-wrap gap-2">
              <label className="btn btn-sm cursor-pointer">
                <Upload size={14} /> Load JSON file
                <input type="file" accept=".json,application/json" className="hidden"
                  onChange={async (e) => { const f = e.target.files?.[0]; if (f) setJsonText(await f.text()); e.target.value = ''; }} />
              </label>
              <button className="btn btn-sm" disabled={busy === 'create' || !jsonText.trim()} onClick={createDataset}>
                {busy === 'create' ? <Loader2 className="spin" size={14} /> : <Plus size={14} />} Create dataset
              </button>
            </div>
          </div>
        </section>

        <section className="glass p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-bold"><Play size={18} style={{ color: 'var(--accent)' }} /> Run evaluation</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div><label className="label">Top-K</label>
              <select className="input" value={topK} onChange={(e) => setTopK(Number(e.target.value))}>
                {[3, 5, 10].map((k) => <option key={k} value={k}>Top {k}</option>)}
              </select></div>
            <div><label className="label">Retrieval</label>
              <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="dense">Dense</option><option value="hybrid">Hybrid</option>
              </select></div>
            <div className="flex items-end pb-2"><Toggle on={rerank} onChange={setRerank} label="Reranking" /></div>
          </div>
          <button className="btn btn-primary mt-4" disabled={busy === 'run' || !datasetId} onClick={run}>
            {busy === 'run' ? <Loader2 className="spin" size={15} /> : <Play size={15} />}
            {busy === 'run' ? 'Running evaluation…' : 'Run evaluation'}
          </button>
          {!result && busy !== 'run' && <p className="muted mt-4 text-sm">Metrics are calculated from actual retrieval against the selected ground-truth dataset — never fabricated.</p>}
          {result && (
            <div className="mt-5">
              <MetricCards metrics={result.metrics || {}} />
              {perQuestion.length > 0 && (
                <div className="glass2 mt-4 max-h-[420px] overflow-auto">
                  <table className="table min-w-[560px]">
                    <thead><tr><th>Question</th><th>Hit</th><th>Rank</th><th>Retrieved sources</th></tr></thead>
                    <tbody>
                      {perQuestion.map((q: any, i: number) => (
                        <tr key={i}>
                          <td className="max-w-[260px]">{q.question || `Question ${i + 1}`}</td>
                          <td>{q.hit === true || q.found === true ? '✓' : q.hit === false || q.found === false ? '—' : (q.precision_at_k != null ? fmtMetric(q.precision_at_k) : '—')}</td>
                          <td>{q.rank ?? q.reciprocal_rank ?? '—'}</td>
                          <td className="muted text-xs">{(q.sources || q.retrieved || []).map((s: any) => `${s.filename || ''}${s.page ? ` p.${s.page}` : ''}`).join(' · ') || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
      {datasets.length === 0 && !result && (
        <div className="mt-4"><EmptyState title="Start with the sample dataset" hint="It lets you verify the whole evaluation pipeline end-to-end before building your own ground-truth set." /></div>
      )}
    </div>
  );
}

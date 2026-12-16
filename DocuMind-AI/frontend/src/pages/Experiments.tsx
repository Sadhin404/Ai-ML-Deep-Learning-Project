import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FlaskConical, Loader2, Play, Plus, Trash2 } from 'lucide-react';
import { api, apiBlob, asList, fmtDate } from '../api';
import { CHUNKING, EMBEDDING_MODELS } from '../types';
import { EmptyState, PageHeader, Toggle, useToast } from '../components/ui';
import { fmtMetric } from './Evaluation';

interface Config { chunking_strategy: string; embedding_model: string; retrieval_method: string; rerank: boolean; top_k: number }
const base = (): Config => ({ chunking_strategy: 'overlapping', embedding_model: EMBEDDING_MODELS[0], retrieval_method: 'dense', rerank: false, top_k: 5 });

const PRESETS: { name: string; make: () => Config[] }[] = [
  { name: 'Chunking comparison', make: () => CHUNKING.map((c) => ({ ...base(), chunking_strategy: c.value })) },
  { name: 'Embedding comparison', make: () => EMBEDDING_MODELS.map((m) => ({ ...base(), embedding_model: m })) },
  { name: 'Retrieval: dense vs hybrid', make: () => [{ ...base() }, { ...base(), retrieval_method: 'hybrid' }] },
  { name: 'Reranking on/off', make: () => [{ ...base() }, { ...base(), rerank: true }] },
  { name: 'Top-K: 3 / 5 / 10', make: () => [3, 5, 10].map((k) => ({ ...base(), top_k: k })) },
];

const label = (c: any) =>
  [c.chunking_strategy, (c.embedding_model || '').split('/').pop(), c.retrieval_method, c.rerank ? 'rerank' : 'no-rerank', `k=${c.top_k}`]
    .filter(Boolean).join(' · ');

export default function Experiments() {
  const { toast } = useToast();
  const [datasets, setDatasets] = useState<any[]>([]);
  const [datasetId, setDatasetId] = useState('');
  const [name, setName] = useState('Chunking comparison');
  const [configs, setConfigs] = useState<Config[]>(PRESETS[0].make());
  const [running, setRunning] = useState(false);
  const [experiment, setExperiment] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);

  const load = useCallback(async () => {
    try {
      const ds = asList(await api('/api/evaluation/datasets'), 'datasets');
      setDatasets(ds); if (ds[0]) setDatasetId((prev) => prev || String(ds[0].id));
    } catch { /* offline */ }
    try { setHistory(asList(await api('/api/experiments'), 'experiments')); } catch { /* offline */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const update = (i: number, patch: Partial<Config>) => setConfigs(configs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const run = async () => {
    if (!datasetId) { toast('Import or create an evaluation dataset first (Evaluation page).', 'err'); return; }
    if (!configs.length) { toast('Add at least one configuration.', 'err'); return; }
    setRunning(true); setExperiment(null);
    try {
      const res: any = await api('/api/experiments/run', {
        body: { name: name.trim() || 'Experiment', dataset_id: isNaN(Number(datasetId)) ? datasetId : Number(datasetId), configurations: configs },
      });
      setExperiment(res);
      toast('Experiment finished — results below.');
      load();
    } catch (e: any) { toast(e?.message || 'Experiment failed.', 'err'); }
    finally { setRunning(false); }
  };

  const openHistory = async (id: any) => {
    try {
      const res: any = await api(`/api/experiments/${id}/results`).catch(() => api(`/api/experiments/${id}`));
      setExperiment({ id, results: asList(res, 'results').length ? asList(res, 'results') : res?.results, ...res });
    } catch (e: any) { toast(e?.message || 'Could not load experiment.', 'err'); }
  };

  const exportFile = async (format: 'csv' | 'json') => {
    const id = experiment?.id ?? experiment?.experiment_id;
    if (id == null) { toast('Run or open an experiment first.', 'err'); return; }
    try {
      const blob = await apiBlob(`/api/experiments/${id}/export?format=${format}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `experiment-${id}.${format}`; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) { toast(e?.message || 'Export failed.', 'err'); }
  };

  const results: any[] = experiment?.results || experiment?.experiment_results || [];
  const metricKeys = Array.from(new Set(results.flatMap((r) => Object.keys(r.metrics || {}).filter((k) => typeof r.metrics[k] === 'number' && r.metrics[k] <= 1))));
  const chartData = results.map((r, i) => ({
    name: `#${i + 1}`,
    ...Object.fromEntries(metricKeys.map((k) => [k, r.metrics?.[k] ?? null])),
  }));
  const COLORS = ['#6d5cff', '#4f8cff', '#34d399', '#fbbf24', '#f472b6', '#22d3ee'];

  return (
    <div>
      <PageHeader title="Experiment Lab" sub="Compare RAG configurations on the same evaluation dataset. Every result is measured, timestamped and exportable." />
      <section className="glass p-5 sm:p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div><label className="label">Experiment name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><label className="label">Evaluation dataset</label>
            <select className="input" value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
              <option value="">— select a dataset —</option>
              {datasets.map((d) => <option key={String(d.id)} value={String(d.id)}>{d.name} ({d.question_count ?? '?'} questions)</option>)}
            </select></div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="muted self-center text-xs font-bold uppercase tracking-wide">Presets</span>
          {PRESETS.map((p) => (
            <button key={p.name} className="btn btn-sm" onClick={() => { setConfigs(p.make()); setName(p.name); }}>{p.name}</button>
          ))}
        </div>

        <div className="mt-5 grid gap-3">
          {configs.map((c, i) => (
            <div key={i} className="glass2 grid items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[36px_1fr_1fr_1fr_auto_auto_auto]">
              <span className="grid h-8 w-8 place-items-center rounded-full text-xs font-extrabold text-white" style={{ background: 'linear-gradient(135deg,#2563eb,#6d5cff)' }}>{i + 1}</span>
              <div><label className="label">Chunking</label>
                <select className="input" value={c.chunking_strategy} onChange={(e) => update(i, { chunking_strategy: e.target.value })}>
                  {CHUNKING.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                </select></div>
              <div><label className="label">Embedding model</label>
                <select className="input" value={c.embedding_model} onChange={(e) => update(i, { embedding_model: e.target.value })}>
                  {EMBEDDING_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select></div>
              <div><label className="label">Retrieval</label>
                <select className="input" value={c.retrieval_method} onChange={(e) => update(i, { retrieval_method: e.target.value })}>
                  <option value="dense">Dense</option><option value="hybrid">Hybrid</option>
                </select></div>
              <div><label className="label">Top-K</label>
                <select className="input" value={c.top_k} onChange={(e) => update(i, { top_k: Number(e.target.value) })}>
                  {[3, 5, 10].map((k) => <option key={k} value={k}>{k}</option>)}
                </select></div>
              <div className="pb-2"><Toggle on={c.rerank} onChange={(v) => update(i, { rerank: v })} label="Rerank" /></div>
              <button className="btn btn-sm btn-danger" aria-label="Remove configuration" onClick={() => setConfigs(configs.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn" onClick={() => setConfigs([...configs, base()])}><Plus size={15} /> Add configuration</button>
          <button className="btn btn-primary" disabled={running} onClick={run}>
            {running ? <Loader2 className="spin" size={15} /> : <Play size={15} />}
            {running ? `Running ${configs.length} configuration(s)…` : 'Run experiment'}
          </button>
        </div>
        {running && <p className="muted mt-3 text-sm">Each configuration is evaluated against the same dataset. This can take a while with larger embedding models.</p>}
      </section>

      {experiment && (
        <section className="glass mt-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 font-bold"><FlaskConical size={18} style={{ color: 'var(--accent)' }} />
              {experiment.name || 'Experiment results'}{experiment.id != null ? <span className="muted font-medium">#{experiment.id}</span> : null}</h2>
            <span className="ml-auto flex gap-2">
              <button className="btn btn-sm" onClick={() => exportFile('csv')}><Download size={14} /> CSV</button>
              <button className="btn btn-sm" onClick={() => exportFile('json')}><Download size={14} /> JSON</button>
            </span>
          </div>
          {results.length === 0
            ? <p className="muted mt-4 text-sm">The backend returned no result rows for this experiment.</p>
            : <>
                <div className="glass2 mt-4 overflow-x-auto">
                  <table className="table min-w-[720px]">
                    <thead><tr><th>#</th><th>Configuration</th>{metricKeys.map((k) => <th key={k}>{k.replace(/_/g, ' ')}</th>)}<th>Latency</th></tr></thead>
                    <tbody>
                      {results.map((r, i) => (
                        <tr key={i}>
                          <td className="font-bold">{i + 1}</td>
                          <td className="text-[13px]">{label(r.configuration || r.config || r)}</td>
                          {metricKeys.map((k) => <td key={k} className="font-semibold">{r.metrics?.[k] != null ? fmtMetric(r.metrics[k]) : '—'}</td>)}
                          <td>{r.latency_ms != null ? `${Math.round(r.latency_ms)} ms` : r.metrics?.avg_response_ms != null ? `${Math.round(r.metrics.avg_response_ms)} ms` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {metricKeys.length > 0 && (
                  <div className="mt-5 h-[280px]"><ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(130,150,210,.25)" />
                      <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--muted)' }} />
                      <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                      <Tooltip contentStyle={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)' }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      {metricKeys.map((k, i) => <Bar key={k} dataKey={k} name={k.replace(/_/g, ' ')} fill={COLORS[i % COLORS.length]} radius={[5, 5, 0, 0]} />)}
                    </BarChart></ResponsiveContainer></div>
                )}
              </>}
        </section>
      )}

      <section className="mt-4">
        <h2 className="mb-3 font-bold">Experiment history</h2>
        {history.length === 0
          ? <EmptyState title="No experiments yet" hint="Configure a comparison above and run it. Past experiments will be listed here with their configuration and timestamp." />
          : <div className="glass overflow-x-auto"><table className="table min-w-[620px]">
              <thead><tr><th>Name</th><th>Dataset</th><th>Configurations</th><th>Run at</th><th /></tr></thead>
              <tbody>
                {history.map((h: any) => (
                  <tr key={String(h.id)}>
                    <td className="font-semibold">{h.name || `Experiment #${h.id}`}</td>
                    <td>{h.dataset_name || h.dataset_id || '—'}</td>
                    <td>{h.configuration_count ?? h.configurations?.length ?? h.results?.length ?? '—'}</td>
                    <td className="whitespace-nowrap">{fmtDate(h.created_at)}</td>
                    <td className="text-right"><button className="btn btn-sm" onClick={() => openHistory(h.id)}>View results</button></td>
                  </tr>
                ))}
              </tbody></table></div>}
      </section>
    </div>
  );
}

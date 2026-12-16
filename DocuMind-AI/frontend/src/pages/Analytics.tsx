import { useCallback, useEffect, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, fmtBytes, fmtMs } from '../api';
import { EmptyState, ErrorState, PageHeader, Skeletons } from '../components/ui';

const tooltipStyle = { background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)' } as const;

export default function Analytics() {
  const [overview, setOverview] = useState<any>(null);
  const [perf, setPerf] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [o, p] = await Promise.all([api('/api/analytics/overview'), api('/api/analytics/performance')]);
      setOverview(o); setPerf(p); setError('');
    } catch (e: any) { setError(e?.message || 'Could not load analytics.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <div><PageHeader title="Analytics" /><Skeletons n={3} /></div>;
  if (error) return <div><PageHeader title="Analytics" /><ErrorState message={error} onRetry={load} /></div>;

  const perDay: any[] = perf?.questions_per_day || [];
  const modelUsage: any[] = (perf?.model_usage || []).map((m: any) => ({ model: m.model || m.name || 'unknown', count: m.count ?? m.questions ?? 0 }));
  const hasData = (overview?.total_documents ?? 0) > 0 || (overview?.questions_asked ?? 0) > 0;

  const cards = [
    ['Documents', overview?.total_documents ?? 0],
    ['Indexed', overview?.indexed_documents ?? 0],
    ['Chunks', overview?.total_chunks ?? 0],
    ['Questions', overview?.questions_asked ?? 0],
    ['Storage', fmtBytes(overview?.storage_bytes)],
    ['Avg retrieval', fmtMs(perf?.avg_retrieval_ms)],
    ['Avg response', fmtMs(perf?.avg_response_ms)],
    ['Avg processing', fmtMs(perf?.avg_processing_ms)],
  ];

  return (
    <div>
      <PageHeader title="Analytics" sub="Real usage and latency measured by the backend — nothing here is estimated or invented." />
      {!hasData ? (
        <EmptyState title="No analytics yet" hint="Upload a document and ask some questions. Usage, latency and model statistics will appear here from real activity." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
            {cards.map(([label, value]) => (
              <div key={String(label)} className="glass p-5">
                <div className="text-[24px] font-extrabold leading-none">{value}</div>
                <div className="muted mt-1.5 text-xs font-semibold">{label}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
            <section className="glass p-5">
              <h2 className="font-bold">Questions per day</h2>
              {perDay.length === 0 ? <p className="muted py-10 text-center text-sm">No questions recorded yet.</p> : (
                <div className="mt-3 h-[240px]"><ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={perDay}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(130,150,210,.25)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Area type="monotone" dataKey="count" name="Questions" stroke="#6d5cff" fill="rgba(109,92,255,.28)" strokeWidth={2} />
                  </AreaChart></ResponsiveContainer></div>
              )}
            </section>
            <section className="glass p-5">
              <h2 className="font-bold">Model usage</h2>
              {modelUsage.length === 0 ? <p className="muted py-10 text-center text-sm">No model calls recorded yet.</p> : (
                <div className="mt-3 h-[240px]"><ResponsiveContainer width="100%" height="100%">
                  <BarChart data={modelUsage}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(130,150,210,.25)" />
                    <XAxis dataKey="model" tick={{ fontSize: 11, fill: 'var(--muted)' }} interval={0} angle={-18} textAnchor="end" height={54} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="count" name="Calls" fill="#4f8cff" radius={[7, 7, 0, 0]} />
                  </BarChart></ResponsiveContainer></div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

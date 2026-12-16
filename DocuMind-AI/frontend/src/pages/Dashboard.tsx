import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FileStack, FlaskConical, HardDrive, Layers, MessageSquareText, UploadCloud } from 'lucide-react';
import { api, fmtBytes, fmtDate } from '../api';
import { CountUp, EmptyState, ErrorState, PageHeader, Reveal, Skeletons, StatusChip } from '../components/ui';
import { useAdvanced } from '../simpleMode';

export default function Dashboard() {
  const [advanced] = useAdvanced();
  const [overview, setOverview] = useState<any>(null);
  const [perf, setPerf] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [o, p] = await Promise.all([
        api('/api/analytics/overview'),
        api('/api/analytics/performance').catch(() => null),
      ]);
      setOverview(o); setPerf(p); setError('');
    } catch (e: any) { setError(e?.message || 'Could not load dashboard.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <div><PageHeader title="Dashboard" /><Skeletons n={4} /></div>;
  if (error) return <div><PageHeader title="Dashboard" /><ErrorState message={error} onRetry={load} /></div>;

  const allKpis = [
    { label: 'Total documents', value: overview?.total_documents ?? 0, icon: FileStack },
    { label: 'Indexed documents', value: overview?.indexed_documents ?? 0, icon: Layers },
    { label: 'Document chunks', value: overview?.total_chunks ?? 0, icon: Layers },
    { label: 'Questions asked', value: overview?.questions_asked ?? 0, icon: MessageSquareText },
    { label: 'Storage used', value: fmtBytes(overview?.storage_bytes), icon: HardDrive },
  ];
  const kpis = advanced ? allKpis : allKpis.filter((k) => ['Total documents', 'Questions asked'].includes(k.label));
  const perDay: any[] = perf?.questions_per_day || [];
  const recentDocs: any[] = overview?.recent_documents || [];
  const recentConvs: any[] = overview?.recent_conversations || [];
  const statusCounts: Record<string, number> = overview?.status_counts || {};
  const empty = (overview?.total_documents ?? 0) === 0;

  return (
    <div>
      <PageHeader title="Dashboard" sub={advanced ? "Your research knowledge space at a glance — all figures come from the backend." : "Upload a PDF, then ask questions in Chat — in Bangla or English."}
        action={<div className="flex gap-2">
          <Link className="btn btn-primary" to="/app/chat"><MessageSquareText size={15} /> Chat with your PDF</Link></div>} />

      {!advanced && (
        <Reveal>
          <section className="relative mb-5 overflow-hidden rounded-3xl p-6 sm:p-8" style={{ background: 'linear-gradient(120deg,#1d2a6b,#4c1d95 55%,#0ea5e9)', color: '#fff' }}>
            <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full" style={{ background: 'rgba(255,255,255,.14)', filter: 'blur(6px)' }} />
            <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full" style={{ background: 'rgba(56,189,248,.25)', filter: 'blur(10px)' }} />
            <div className="relative">
              <h2 className="text-2xl font-extrabold sm:text-3xl">Learning from PDFs, made simple ✨</h2>
              <p className="mt-2 max-w-xl text-sm" style={{ color: 'rgba(255,255,255,.85)' }}>Upload a PDF and ask questions in Bangla or English, with page-level citations. Chat with Gemini without a PDF, study course by course with Focus topic, and test yourself with Exam mode quizzes — all in one place.</p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Link className="btn" style={{ background: '#fff', color: '#312e81', fontWeight: 800 }} to="/app/chat"><MessageSquareText size={15} /> Start chatting</Link>
                <Link className="btn" style={{ background: 'rgba(255,255,255,.16)', color: '#fff', border: '1px solid rgba(255,255,255,.35)' }} to="/app/documents"><UploadCloud size={15} /> Upload a PDF</Link>
              </div>
            </div>
          </section>
        </Reveal>
      )}
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map((k, i) => (
          <Reveal key={k.label} delay={i * 0.06}>
            <div className="glass lift h-full p-5">
              <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: 'rgba(109,92,255,.14)', color: 'var(--accent)' }}><k.icon size={18} /></span>
              <div className="mt-3 text-[26px] font-extrabold leading-none">{typeof k.value === 'number' ? <CountUp value={k.value} /> : k.value}</div>
              <div className="muted mt-1.5 text-xs font-semibold">{k.label}</div>
            </div>
          </Reveal>
        ))}
      </div>

      {empty ? (
        <div className="mt-6">
          <EmptyState title="Ekhono kono Upload a PDF ni"
            hint="Upload your first PDF, then ask questions in Bangla or English. You can also chat with Gemini without a PDF."
            action={<Link className="btn btn-primary" to="/app/documents"><UploadCloud size={15} /> Prothom Upload a PDF</Link>} />
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
          <div className="grid gap-4">
            <section className="glass p-5">
              <div className="flex items-center justify-between"><h2 className="font-bold">Recent uploads</h2>
                <Link to="/app/documents" className="text-sm font-bold" style={{ color: 'var(--accent)' }}>View all</Link></div>
              {recentDocs.length === 0 ? <p className="muted py-4 text-sm">No uploads yet.</p> : (
                <ul className="mt-3 grid gap-2.5">
                  {recentDocs.slice(0, 5).map((d: any) => (
                    <li key={String(d.id)} className="flex items-center gap-3 text-sm">
                      <span className="min-w-0 flex-1 truncate font-medium" title={d.filename}>{d.filename}</span>
                      <span className="muted hidden text-xs sm:block">{fmtDate(d.created_at)}</span>
                      {advanced ? <StatusChip status={d.status} /> : <span className="chip" style={{ color: 'var(--good)' }}>PDF uploaded ✓</span>}
                    </li>
                  ))}
                </ul>)}
            </section>
            <section className="glass p-5">
              <div className="flex items-center justify-between"><h2 className="font-bold">Recent conversations</h2>
                <Link to="/app/chat" className="text-sm font-bold" style={{ color: 'var(--accent)' }}>Open chat</Link></div>
              {recentConvs.length === 0 ? <p className="muted py-4 text-sm">No conversations yet — ask your first question in Chat.</p> : (
                <ul className="mt-3 grid gap-2.5">
                  {recentConvs.slice(0, 5).map((c: any) => (
                    <li key={String(c.id)} className="flex items-center gap-3 text-sm">
                      <MessageSquareText size={15} style={{ color: 'var(--accent2)' }} />
                      <span className="min-w-0 flex-1 truncate font-medium" title={c.title}>{c.title || 'Untitled conversation'}</span>
                      <span className="muted text-xs">{fmtDate(c.created_at)}</span>
                    </li>
                  ))}
                </ul>)}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Save, ServerCog, XCircle } from 'lucide-react';
import { api } from '../api';
import { CHUNKING, EMBEDDING_MODELS, type Health, type Settings as SettingsType } from '../types';
import { useAuth, useTheme } from '../auth';
import { PageHeader, Toggle, useToast } from '../components/ui';
import { useAdvanced } from '../simpleMode';

export default function Settings() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState('');
  const [s, setS] = useState<SettingsType>({
    embedding_model: EMBEDDING_MODELS[0], chunking_strategy: 'overlapping', chunk_size: 800,
    chunk_overlap: 120, top_k: 5, retrieval_method: 'dense', rerank: false, llm_model: '',
  });
  const [saving, setSaving] = useState(false);
  const [advanced, setAdvancedMode] = useAdvanced();

  const load = useCallback(async () => {
    try { setHealth(await api('/api/health')); setHealthError(''); }
    catch (e: any) { setHealthError(e?.message || 'Backend unreachable.'); }
    try {
      const data: any = await api('/api/settings');
      if (data) setS((prev) => ({ ...prev, ...(data.settings ?? data) }));
    } catch { /* defaults remain; saving will surface errors */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await api('/api/settings', { method: 'PUT', body: { ...s, theme } });
      toast('Settings saved.');
    } catch (e: any) { toast(e?.message || 'Could not save settings.', 'err'); }
    finally { setSaving(false); }
  };
  const set = (patch: Partial<SettingsType>) => setS({ ...s, ...patch });

  return (
    <div>
      <PageHeader title="Settings" sub={advanced ? "Defaults for ingestion and retrieval, plus live backend status." : "Your profile and theme — everything else is set up for you."} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <section className="glass p-5 sm:p-6">
            <h2 className="font-bold">Profile</h2>
            <dl className="mt-3 grid gap-2 text-sm">
              <div className="flex gap-3"><dt className="muted w-24 font-semibold">Name</dt><dd className="font-medium">{user?.name || '—'}</dd></div>
              <div className="flex gap-3"><dt className="muted w-24 font-semibold">Email</dt><dd className="font-medium">{user?.email || '—'}</dd></div>
            </dl>
            <div className="mt-5">
              <label className="label">Theme</label>
              <div className="flex gap-2">
                {(['dark', 'light'] as const).map((t) => (
                  <button key={t} className={`btn btn-sm ${theme === t ? 'btn-primary' : ''}`} onClick={() => setTheme(t)}>
                    {t === 'dark' ? 'Dark navy' : 'Light'}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-5 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold">Advanced option</div>
                <div className="muted text-xs">Turn on to see research tools and technical settings. Not needed for everyday use.</div>
              </div>
              <input type="checkbox" checked={advanced} onChange={(e) => setAdvancedMode(e.target.checked)} />
            </div>
          </section>

          {advanced && <section className="glass p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-bold"><ServerCog size={18} style={{ color: 'var(--accent)' }} /> Backend status</h2>
            {healthError ? (
              <p className="mt-3 flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--bad)' }}>
                <XCircle size={16} /> {healthError} Start the backend, then reload this page.
              </p>
            ) : !health ? (
              <p className="muted mt-3 flex items-center gap-2 text-sm"><Loader2 className="spin" size={15} /> Checking backend…</p>
            ) : (
              <dl className="mt-3 grid gap-2.5 text-sm">
                <div className="flex items-center gap-3"><dt className="muted w-40 font-semibold">API</dt>
                  <dd className="flex items-center gap-1.5 font-medium"><CheckCircle2 size={15} style={{ color: 'var(--good)' }} />{health.status || 'ok'}</dd></div>
                <div className="flex items-center gap-3"><dt className="muted w-40 font-semibold">LLM (Gemini)</dt>
                  <dd className="font-medium">{health.llm_configured
                    ? <span style={{ color: 'var(--good)' }}>Configured{health.llm_model ? ` · ${health.llm_model}` : ''}</span>
                    : <span style={{ color: 'var(--warn)' }}>Not configured — extractive fallback answers are used and clearly labelled</span>}</dd></div>
                <div className="flex gap-3"><dt className="muted w-40 font-semibold">Embedding backend</dt><dd className="font-medium">{health.embedding_backend || '—'}</dd></div>
                <div className="flex gap-3"><dt className="muted w-40 font-semibold">Vector backend</dt><dd className="font-medium">{health.vector_backend || '—'}</dd></div>
              </dl>
            )}
            <p className="muted mt-4 flex items-start gap-2 text-xs leading-relaxed">
              <KeyRound size={14} className="mt-0.5 flex-none" />
              API keys live only in the backend environment (<code>.env</code>). They are never sent to, or stored in, this browser app.
            </p>
          </section>}
        </div>

        {advanced && <section className="glass p-5 sm:p-6">
          <h2 className="font-bold">RAG defaults</h2>
          <p className="muted mt-1 text-sm">Used as defaults for new uploads and questions. Changing the embedding model does not re-embed existing documents — re-index them from Documents.</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div><label className="label">Embedding model</label>
              <select className="input" value={s.embedding_model} onChange={(e) => set({ embedding_model: e.target.value })}>
                {EMBEDDING_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select></div>
            <div><label className="label">LLM model (server-side)</label>
              <input className="input" value={s.llm_model || ''} onChange={(e) => set({ llm_model: e.target.value })} placeholder="e.g. gemini-2.0-flash" /></div>
            <div><label className="label">Chunking strategy</label>
              <select className="input" value={s.chunking_strategy} onChange={(e) => set({ chunking_strategy: e.target.value })}>
                {CHUNKING.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select></div>
            <div><label className="label">Retrieval method</label>
              <select className="input" value={s.retrieval_method} onChange={(e) => set({ retrieval_method: e.target.value })}>
                <option value="dense">Dense</option><option value="hybrid">Hybrid (lexical + dense)</option>
              </select></div>
            <div><label className="label">Chunk size (chars)</label>
              <input className="input" type="number" min={100} max={8000} step={50} value={s.chunk_size} onChange={(e) => set({ chunk_size: Number(e.target.value) })} /></div>
            <div><label className="label">Chunk overlap</label>
              <input className="input" type="number" min={0} max={2000} step={10} value={s.chunk_overlap} onChange={(e) => set({ chunk_overlap: Number(e.target.value) })} /></div>
            <div><label className="label">Default Top-K</label>
              <select className="input" value={s.top_k} onChange={(e) => set({ top_k: Number(e.target.value) })}>
                {[3, 5, 8, 10].map((k) => <option key={k} value={k}>{k}</option>)}
              </select></div>
            <div className="flex items-end pb-2"><Toggle on={!!s.rerank} onChange={(v) => set({ rerank: v })} label="Reranking by default" /></div>
          </div>
          <button className="btn btn-primary mt-6" disabled={saving} onClick={save}>
            {saving ? <Loader2 className="spin" size={15} /> : <Save size={15} />} Save settings
          </button>
        </section>}
      </div>
    </div>
  );
}

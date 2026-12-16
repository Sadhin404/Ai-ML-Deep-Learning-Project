import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Download, Eraser, FileStack, Paperclip, Loader2, Plus, RotateCcw, Send, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { api, asList, fmtMs } from '../api';
import type { Conversation, Doc, Message } from '../types';
import { EmptyState, Markdown, PageHeader, ProviderBadge, SourceChips, Toggle, useToast } from '../components/ui';
import QuizPanel from '../components/QuizPanel';
import { exportChatMarkdown, exportChatPdf } from '../exportChat';
import { useAdvanced } from '../simpleMode';

export default function Chat() {
  const { toast } = useToast();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [convId, setConvId] = useState<number | string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selected, setSelected] = useState<(number | string)[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [topK, setTopK] = useState(5);
  const [method, setMethod] = useState('hybrid');
  const [rerank, setRerank] = useState(false);
  const [general, setGeneral] = useState(false);
  const [exam, setExam] = useState(false);
  const [research, setResearch] = useState(false);
  const [focus, setFocus] = useState(false);
  const [onlyDoc, setOnlyDoc] = useState(false);
  const [topics, setTopics] = useState<string[]>(['']);
  const [advanced] = useAdvanced();
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [showScope, setShowScope] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const indexed = docs.filter((d) => ['indexed', 'ready', 'completed', 'done'].includes((d.status || '').toLowerCase()));

  const loadMeta = useCallback(async () => {
    try { setDocs(asList(await api('/api/documents'), 'documents')); } catch { /* banner covers offline */ }
    try { setConversations(asList(await api('/api/conversations'), 'conversations')); } catch { /* ignore */ }
  }, []);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const form = new FormData();
      Array.from(files).forEach((f) => form.append('files', f));
      const res: any = await api('/api/documents/upload', { form });
      const docsUp = res?.documents || [];
      const ok = docsUp.filter((d: any) => d.status === 'indexed').length;
      toast(ok ? "PDF uploaded ✓ — you can ask questions now." : "Uploaded, but the file could not be read. Please try another PDF.", ok ? undefined : "err");
      await loadMeta();
    } catch (e: any) { toast(e?.message || 'Upload failed.', 'err'); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const openConversation = async (id: number | string) => {
    try {
      const data: any = await api(`/api/conversations/${id}`);
      setConvId(id);
      setMessages(asList<Message>(data, 'messages').map((m) => ({ ...m, sources: m.sources || [] })));
    } catch (e: any) { toast(e?.message || 'Could not open conversation.', 'err'); }
  };
  const newConversation = () => { setConvId(null); setMessages([]); setQuestion(''); };
  const deleteConversation = async (id: number | string) => {
    if (!confirm('Delete this conversation?')) return;
    try {
      await api(`/api/conversations/${id}`, { method: 'DELETE' });
      if (String(convId) === String(id)) newConversation();
      loadMeta(); toast('Conversation deleted.');
    } catch (e: any) { toast(e?.message || 'Delete failed.', 'err'); }
  };

  const ask = async (q: string) => {
    const text = q.trim();
    if (!text || busy) return;
    setBusy(true); setQuestion('');
    setMessages((m) => [...m, { role: 'user', content: text }]);
    try {
      const res: any = await api('/api/chat', {
        body: {
          question: text, conversation_id: convId,
          document_ids: selected.length ? selected : null,
          top_k: topK, retrieval_method: method, rerank, mode: general ? 'general' : 'grounded',
          focus_topics: focus ? topics.map((x) => x.trim()).filter(Boolean).slice(0, 10) : null,
          only_document: onlyDoc,
        },
      });
      if (res?.conversation_id != null) setConvId(res.conversation_id);
      setMessages((m) => [...m, {
        role: 'assistant', content: res?.answer ?? 'No answer was returned.',
        provider: res?.provider, model: res?.model, sources: res?.sources || [],
        grounded: res?.grounded, retrieval_ms: res?.retrieval_ms, response_ms: res?.response_ms,
      }]);
      loadMeta();
    } catch (e: any) {
      setMessages((m) => [...m, { role: 'assistant', content: `⚠ ${e?.message || 'The request failed. Please retry.'}`, sources: [] }]);
    } finally { setBusy(false); }
  };

  const lastQuestion = [...messages].reverse().find((m) => m.role === 'user')?.content;
  const toggleDoc = (id: number | string) =>
    setSelected((s) => s.some((x) => String(x) === String(id)) ? s.filter((x) => String(x) !== String(id)) : [...s, id]);

  return (
    <div>
      <PageHeader title="Chat with your documents" sub="Answers are grounded in retrieved passages, with clickable page-level citations."
        action={<button className="btn" onClick={newConversation}><Plus size={15} /> New conversation</button>} />

      {docs.length > 0 && indexed.length === 0 && (
        <div className="mb-4 rounded-2xl px-4 py-3 text-sm" style={{ background: 'rgba(217,119,6,.13)', border: '1px solid rgba(217,119,6,.4)' }}>
          No documents are indexed yet — check their status on the <Link to="/app/documents" className="font-bold underline">Documents</Link> page before asking questions.
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[250px_1fr]">
        {/* Conversation history */}
        <aside className="glass order-2 p-3 lg:order-1">
          <div className="label px-1">Conversations</div>
          {conversations.length === 0
            ? <p className="muted px-1 py-2 text-sm">No conversations yet. Ask your first question.</p>
            : <ul className="grid max-h-[420px] gap-1 overflow-y-auto">
                {conversations.map((c) => (
                  <li key={String(c.id)} className="group flex items-center gap-1">
                    <button onClick={() => openConversation(c.id)}
                      className="min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-left text-sm font-medium"
                      style={String(convId) === String(c.id) ? { background: 'rgba(109,92,255,.16)' } : undefined}
                      title={c.title}>{c.title || 'Untitled'}{c.message_count != null ? <span className="muted"> · {c.message_count}</span> : null}</button>
                    <button aria-label="Delete conversation" className="btn btn-sm btn-danger" onClick={() => deleteConversation(c.id)}><Trash2 size={13} /></button>
                  </li>
                ))}
              </ul>}
        </aside>

        {/* Main chat column */}
        <section className="glass order-1 flex min-h-[560px] flex-col lg:order-2">
          {/* Scope + retrieval controls */}
          <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn btn-primary btn-sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="spin" size={14} /> : <Paperclip size={14} />} Upload PDF
              </button>
              <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" multiple hidden onChange={(e) => uploadFiles(e.target.files)} />
              {advanced && <button className="btn btn-sm" onClick={() => setShowScope(!showScope)}>
                <FileStack size={14} /> {selected.length ? `${selected.length} document(s) selected` : 'All indexed documents'}
              </button>}
              {advanced && <><label className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--muted)' }}>Top-K
                <select className="input" style={{ width: 72, padding: '5px 8px' }} value={topK} onChange={(e) => setTopK(Number(e.target.value))}>
                  {[3, 5, 8, 10].map((k) => <option key={k} value={k}>{k}</option>)}
                </select></label>
              <label className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--muted)' }}>Retrieval
                <select className="input" style={{ width: 108, padding: '5px 8px' }} value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="dense">Dense</option><option value="hybrid">Hybrid</option>
                </select></label>
              <Toggle on={rerank} onChange={setRerank} label="Rerank" /></>}
              <Toggle on={onlyDoc} onChange={(v) => { setOnlyDoc(v); if (v) { setGeneral(false); setFocus(false); } }} label="Only document" />
              <Toggle on={general && !focus && !onlyDoc} onChange={(v) => { if (!focus && !onlyDoc) setGeneral(v); }} label="Answer beyond the PDF" />
              <Toggle on={exam && !focus} onChange={(v) => { if (!focus) setExam(v); }} label="Exam mode (quiz)" />
              <Toggle on={research && !focus} onChange={(v) => { if (!focus) setResearch(v); }} label="Research mode" />
              <Toggle on={focus} onChange={(v) => { setFocus(v); if (v) { setGeneral(false); setExam(false); setResearch(false); setOnlyDoc(false); } }} label="Focus topic" />
              {messages.length > 0 && (
                <span className="ml-auto flex gap-2">
                  <button className="btn btn-sm" onClick={() => { try { exportChatPdf(messages); } catch (e: any) { toast(e?.message || 'Export failed.', 'err'); } }}>
                    <Download size={14} /> Export PDF</button>
                  <button className="btn btn-sm" onClick={() => exportChatMarkdown(messages)}>
                    <Download size={14} /> Markdown</button>
                  <button className="btn btn-sm" onClick={newConversation}><Eraser size={14} /> Clear</button>
                </span>)}
            </div>
            {focus && (
              <div className="mt-3">
                <p className="muted text-xs font-semibold">Add 1 to 10 topic names — Gemini will answer only within these topics.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {topics.map((tp, i) => (
                    <span key={i} className="flex items-center gap-1">
                      <input className="input" style={{ width: 160, padding: '6px 10px' }} placeholder={`Topic ${i + 1}`} value={tp}
                        onChange={(e) => setTopics(topics.map((x, j) => (j === i ? e.target.value : x)))} />
                      {topics.length > 1 && <button className="btn btn-sm" onClick={() => setTopics(topics.filter((_, j) => j !== i))}>✕</button>}
                    </span>
                  ))}
                  {topics.length < 10 && <button className="btn btn-sm" onClick={() => setTopics([...topics, ''])}>+ Add topic</button>}
                </div>
              </div>
            )}
            {research && !focus && (
              <div className="mt-3 flex flex-wrap gap-2">
                {[
                  ['Summary', 'Give a clear summary of this document'],
                  ['Key findings', 'What are the key findings of this document?'],
                  ['Methodology', 'Explain the methodology in simple terms'],
                  ['Limitations', 'What are the limitations of this work?'],
                  ['Study notes', 'Create study notes for exam preparation'],
                  ['Important questions', 'List important questions from this document with answers'],
                ].map(([label, q]) => (
                  <button key={label} className="btn btn-sm" disabled={busy} onClick={() => ask(q)}>{label}</button>
                ))}
              </div>
            )}
            {showScope && (
              <div className="mt-3 grid max-h-44 gap-1.5 overflow-y-auto">
                {docs.length === 0 && <p className="muted text-sm">No documents uploaded yet. <Link to="/app/documents" className="font-bold underline">Upload one</Link>.</p>}
                {docs.map((d) => (
                  <label key={String(d.id)} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm" style={{ background: 'var(--surface)' }}>
                    <input type="checkbox" checked={selected.some((x) => String(x) === String(d.id))} onChange={() => toggleDoc(d.id)} />
                    <span className="min-w-0 flex-1 truncate font-medium">{d.filename}</span>
                    <span className="muted text-xs">{d.status}</span>
                  </label>
                ))}
                {selected.length > 0 && <button className="btn btn-sm justify-self-start" onClick={() => setSelected([])}>Use all indexed documents</button>}
              </div>
            )}
          </div>

          {exam && !focus && <QuizPanel documentIds={selected} />}

          {/* Thread */}
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
            {messages.length === 0 && !busy ? (
              docs.length === 0
                ? <EmptyState title="Ask anything" hint="You can chat without uploading a PDF — answers come from Gemini. With a PDF, answers come from the document with page citations."
                    action={<Link className="btn btn-primary" to="/app/documents">Go to Documents</Link>} />
                : <div className="grid h-full place-items-center py-10 text-center">
                    <div><p className="font-bold">Ask anything about your documents</p>
                      <p className="muted mx-auto mt-1 max-w-md text-sm">For example: “What methodology does this paper use?” or “Summarise the main findings with page references.” If the answer is not in the documents, DocuMind will say so instead of guessing.</p></div>
                  </div>
            ) : (
              <div className="grid gap-4">
                {messages.map((m, i) => m.role === 'user' ? (
                  <div key={i} className="justify-self-end rounded-2xl rounded-br-md px-4 py-3 text-sm font-medium text-white" style={{ background: 'linear-gradient(120deg,#2563eb,#6d5cff)', maxWidth: '85%' }}>
                    {m.content}
                  </div>
                ) : (
                  <article key={i} className="glass2 px-4 py-3.5 sm:px-5" style={{ maxWidth: '96%' }}>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <ProviderBadge provider={m.provider} model={m.model} />
                      {m.grounded === true && <span className="chip" style={{ color: 'var(--good)' }}><ShieldCheck size={12} /> {advanced ? 'Grounded in sources' : 'From PDF'}</span>}
                      {m.grounded === false && <span className="chip" style={{ color: 'var(--warn)' }}><ShieldAlert size={12} /> {advanced ? 'Not found in documents' : 'From Gemini'}</span>}
                      {advanced && (m.retrieval_ms != null || m.response_ms != null) && (
                        <span className="muted text-xs">retrieval {fmtMs(m.retrieval_ms)} · response {fmtMs(m.response_ms)}</span>
                      )}
                      <button className="btn btn-sm ml-auto" onClick={() => { navigator.clipboard?.writeText(m.content); toast('Answer copied.'); }}>
                        <Copy size={13} /> Copy
                      </button>
                    </div>
                    <Markdown text={m.content} />
                    <SourceChips sources={m.sources} />
                  </article>
                ))}
                {busy && (
                  <div className="glass2 flex items-center gap-3 px-4 py-3.5 text-sm" style={{ color: 'var(--muted)' }}>
                    <Loader2 className="spin" size={16} /> Retrieving evidence and generating a grounded answer
                    <span className="dotpulse"><span /><span /><span /></span>
                  </div>
                )}
                <div ref={bottomRef} />
              </div>
            )}
          </div>

          {/* Composer */}
          <form className="flex items-end gap-2 px-4 py-3.5" style={{ borderTop: '1px solid var(--border)' }}
            onSubmit={(e) => { e.preventDefault(); ask(question); }}>
            <textarea className="input" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about your PDF — in Bangla, Banglish or English… (Enter to send)"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(question); } }} />
            {lastQuestion && !busy && (
              <button type="button" className="btn" title="Regenerate last answer" onClick={() => ask(lastQuestion)}><RotateCcw size={15} /></button>
            )}
            <button className="btn btn-primary" disabled={busy || !question.trim()} style={{ padding: '11px 16px' }}>
              {busy ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Ask
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

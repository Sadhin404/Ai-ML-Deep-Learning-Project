import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, BookOpenCheck, FileStack, FlaskConical, MessageSquareText, Moon, Quote, Search, ShieldCheck, Sun } from 'lucide-react';
import { useAuth, useTheme } from '../auth';
import { Logo, OfflineBanner } from '../components/Layout';

const FEATURES = [
  { icon: FileStack, title: 'Multi-document ingestion', text: 'Upload PDF, DOCX and TXT files. Text is extracted page by page, chunked and embedded with full source metadata preserved.' },
  { icon: MessageSquareText, title: 'Grounded answers', text: 'Ask questions across one or many documents. Answers are built only from retrieved evidence — and say so when the documents do not contain the answer.' },
  { icon: Quote, title: 'Verifiable citations', text: 'Every claim links to its source filename and page. Click a citation to open the exact cited page in the built-in viewer.' },
  { icon: Search, title: 'Semantic search', text: 'Search by meaning, not keywords. Inspect retrieved passages with similarity scores before trusting them.' },
  { icon: BookOpenCheck, title: 'Research assistant', text: 'Summaries, key findings, methodology, limitations, research gaps, study notes and side-by-side paper comparison.' },
  { icon: FlaskConical, title: 'Experiment & evaluation lab', text: 'Compare chunking, embedding models, retrieval methods, reranking and Top-K on the same dataset with Precision@K, Recall@K, MRR and nDCG.' },
];
const STEPS = [
  ['Upload', 'Add your papers, reports or notes (PDF / DOCX / TXT).'],
  ['Index', 'Documents are extracted, chunked and embedded into the vector store.'],
  ['Ask', 'Chat with one document or your whole library, with follow-ups.'],
  ['Verify', 'Check every citation against the original page in one click.'],
];

export default function Landing() {
  const { user, loading, guest } = useAuth();
  const navigate = useNavigate();
  const [guestBusy, setGuestBusy] = useState(false);
  const startGuest = async () => { setGuestBusy(true); try { await guest(); navigate('/app'); } catch { setGuestBusy(false); } };
  const { theme, toggle } = useTheme();
  if (!loading && user) return <Navigate to="/app" replace />;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex items-center justify-between py-5">
        <Logo />
        <div className="flex items-center gap-2">
          <button className="btn btn-sm" onClick={toggle} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
          <Link className="btn btn-sm" to="/about">About Us</Link>
          <Link className="btn btn-sm" to="/login">Sign in</Link>
          <Link className="btn btn-primary btn-sm" to="/register">Get started</Link>
        </div>
      </header>
      <OfflineBanner />
      <section className="relative pb-14 pt-8 sm:pt-12">
        <div className="hero-grid absolute inset-0 -z-10" aria-hidden />
        <div className="orb -z-10" style={{ width: 340, height: 340, right: '-60px', top: '-40px', background: 'rgba(109,92,255,.30)' }} aria-hidden />
        <div className="orb -z-10" style={{ width: 280, height: 280, left: '-80px', top: '120px', background: 'rgba(37,99,235,.26)' }} aria-hidden />
        <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_.95fr]">
          <motion.div initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
            <span className="chip" style={{ color: 'var(--accent)' }}><ShieldCheck size={13} /> Retrieval-Augmented Generation · Grounded · Cited</span>
            <h1 className="h1 mt-5">Your Documents.<br /><span className="grad-text">One Intelligent Knowledge Space.</span></h1>
            <p className="muted mt-5 max-w-xl text-[16px] leading-relaxed">
              DocuMind AI turns your papers and reports into a searchable, question-answering knowledge base —
              with page-level citations you can verify, and a research lab to measure retrieval quality honestly.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button className="btn btn-primary" style={{ padding: '12px 22px' }} onClick={startGuest} disabled={guestBusy}>{guestBusy ? 'Opening…' : 'Start researching — no account needed'} <ArrowRight size={16} /></button>
              <Link className="btn" style={{ padding: '12px 22px' }} to="/register">Create free account</Link>
            </div>
            <div className="muted mt-6 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] font-medium">
              <span>PDF · DOCX · TXT</span><span>Page-level citations</span><span>Private to your account</span>
            </div>
          </motion.div>

          {/* Product illustration (decorative — no data) */}
          <motion.div initial={{ opacity: 0, y: 24, filter: 'blur(8px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ duration: 0.7, delay: 0.15, ease: [0.22, 1, 0.36, 1] }} className="relative mx-auto w-full max-w-[480px]" aria-hidden>
            <motion.div animate={{ y: [0, -7, 0] }} transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }} className="glass p-5" style={{ boxShadow: '0 30px 70px rgba(5,10,40,.35)' }}>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#f87171' }} />
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#fbbf24' }} />
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: '#34d399' }} />
                <span className="muted ml-2 text-xs font-bold">Chat with your documents</span>
              </div>
              <div className="mt-4 justify-self-end rounded-2xl rounded-br-md px-3.5 py-2.5 text-[13px] font-medium text-white" style={{ background: 'linear-gradient(120deg,#2563eb,#6d5cff)', maxWidth: '82%', marginLeft: 'auto' }}>
                What methodology does this paper use?
              </div>
              <div className="glass2 mt-3 px-4 py-3.5">
                <div className="skel-line" style={{ width: '92%' }} />
                <div className="skel-line mt-2" style={{ width: '84%' }} />
                <div className="skel-line mt-2" style={{ width: '61%' }} />
                <div className="mt-3.5 flex flex-wrap gap-1.5">
                  <span className="chip" style={{ color: 'var(--accent2)' }}>paper.pdf · p.4</span>
                  <span className="chip" style={{ color: 'var(--accent2)' }}>paper.pdf · p.7</span>
                  <span className="chip" style={{ color: 'var(--good)' }}>Grounded in sources</span>
                </div>
              </div>
              <div className="input mt-3.5 flex items-center justify-between text-[13px]" style={{ color: 'var(--muted)' }}>
                Ask a question about your documents…
                <span className="grid h-7 w-7 place-items-center rounded-lg text-white" style={{ background: 'linear-gradient(135deg,#2563eb,#6d5cff)' }}><ArrowRight size={14} /></span>
              </div>
            </motion.div>
            <motion.div animate={{ y: [0, 6, 0] }} transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }}
              className="glass absolute -bottom-5 -left-3 hidden items-center gap-2.5 px-3.5 py-2.5 sm:flex" style={{ boxShadow: '0 18px 40px rgba(5,10,40,.3)' }}>
              <FileStack size={16} style={{ color: 'var(--accent)' }} />
              <span className="text-xs font-bold">Indexed &amp; searchable</span>
            </motion.div>
            <motion.div animate={{ y: [0, -6, 0] }} transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut', delay: 1.1 }}
              className="glass absolute -right-2 -top-4 hidden items-center gap-2.5 px-3.5 py-2.5 sm:flex" style={{ boxShadow: '0 18px 40px rgba(5,10,40,.3)' }}>
              <Quote size={15} style={{ color: 'var(--accent2)' }} />
              <span className="text-xs font-bold">Click a citation → exact page</span>
            </motion.div>
          </motion.div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f, i) => (
          <motion.article key={f.title} initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }} whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }} viewport={{ once: true, margin: '-40px' }} transition={{ delay: i * 0.07, duration: .55, ease: [0.22,1,0.36,1] }} className="glass lift p-5">
            <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: 'rgba(109,92,255,.14)', color: 'var(--accent)' }}><f.icon size={19} /></span>
            <h3 className="mt-3.5 font-bold">{f.title}</h3>
            <p className="muted mt-1.5 text-sm leading-relaxed">{f.text}</p>
          </motion.article>
        ))}
      </section>

      <section className="glass mt-6 p-6 sm:p-8">
        <h2 className="h2">How it works</h2>
        <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([t, d], i) => (
            <div key={t}>
              <div className="grid h-8 w-8 place-items-center rounded-full text-sm font-extrabold text-white" style={{ background: 'linear-gradient(135deg,#2563eb,#6d5cff)' }}>{i + 1}</div>
              <h3 className="mt-2.5 font-bold">{t}</h3><p className="muted mt-1 text-sm leading-relaxed">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link className="btn btn-primary" to="/register">Create your workspace <ArrowRight size={15} /></Link>
          <span className="muted text-sm">Your documents stay private to your account. API keys never reach the browser.</span>
        </div>
      </section>
      <footer className="muted mt-10 text-center text-xs">DocuMind AI — academic RAG research platform. Answers are grounded in your documents; always verify citations before citing them in your own work.</footer>
    </div>
  );
}

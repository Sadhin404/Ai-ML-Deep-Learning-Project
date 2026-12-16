import { useState } from 'react';
import { CheckCircle2, GraduationCap, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { api } from '../api';
import { ProviderBadge, useToast } from './ui';

interface QuizQuestion {
  question: string;
  options: string[];
  correct_index: number;
  explanation?: string;
  filename?: string;
  page?: number | null;
}

export default function QuizPanel({ documentIds }: { documentIds: (number | string)[] }) {
  const { toast } = useToast();
  const [count, setCount] = useState(20);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);

  const generate = async () => {
    setBusy(true); setSubmitted(false); setAnswers({});
    try {
      const res: any = await api('/api/quiz/generate', {
        body: {
          count,
          topic: topic.trim(),
          document_ids: documentIds.length ? documentIds.map((x) => Number(x)).filter((x) => !Number.isNaN(x)) : null,
        },
      });
      setQuestions(res?.questions || []);
      setProvider(res?.provider || '');
      setModel(res?.model || '');
      if (!res?.questions?.length) toast('No quiz could be generated from these documents yet.', 'err');
    } catch (e: any) {
      toast(e?.message || 'Quiz generation failed.', 'err');
    } finally { setBusy(false); }
  };

  const score = questions.reduce((s, q, i) => s + (answers[i] === q.correct_index ? 1 : 0), 0);
  const answered = Object.keys(answers).length;

  return (
    <div className="px-4 py-4 sm:px-5" style={{ borderBottom: '1px solid var(--border)' }}>
      <div className="flex items-center gap-2">
        <GraduationCap size={18} style={{ color: 'var(--accent)' }} />
        <h3 className="font-bold">Exam preparation — quiz from your PDF</h3>
        {provider && <ProviderBadge provider={provider} model={model} />}
      </div>
      <p className="muted mt-1 text-sm">
        Gemini analyzes your selected document(s) and builds MCQs from the important topics.
        Answer all questions, submit, and the right options with explanations will be shown.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--muted)' }}>Questions
          <select className="input" style={{ width: 76, padding: '6px 8px' }} value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {[5, 10, 15, 20, 25, 30].map((k) => <option key={k} value={k}>{k}</option>)}
          </select></label>
        <input className="input" style={{ flex: '1 1 220px', padding: '7px 10px' }} value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Topic (optional) — e.g. methodology, or in Bangla: ফলাফল অংশ থেকে" />
        <button className="btn btn-primary btn-sm" style={{ padding: '8px 14px' }} onClick={generate} disabled={busy}>
          {busy ? <Loader2 className="spin" size={15} /> : <GraduationCap size={15} />}
          {busy ? 'Analyzing PDF…' : questions.length ? 'Generate new quiz' : 'Generate quiz'}
        </button>
      </div>

      {questions.length > 0 && (
        <div className="mt-4 grid gap-4">
          {submitted && (
            <div className="rounded-2xl px-4 py-3 text-center font-bold"
              style={{ background: 'rgba(109,92,255,.14)', border: '1px solid var(--border)' }}>
              Your score: {score} / {questions.length} ({Math.round((score / questions.length) * 100)}%)
            </div>
          )}
          {questions.map((q, qi) => (
            <div key={qi} className="rounded-2xl p-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <p className="font-semibold">{qi + 1}. {q.question}</p>
              <div className="mt-3 grid gap-2">
                {q.options.map((opt, oi) => {
                  const picked = answers[qi] === oi;
                  const isRight = submitted && oi === q.correct_index;
                  const isWrongPick = submitted && picked && oi !== q.correct_index;
                  return (
                    <button key={oi} type="button" disabled={submitted}
                      onClick={() => setAnswers((a) => ({ ...a, [qi]: oi }))}
                      className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium"
                      style={{
                        border: '1px solid var(--border)',
                        background: isRight ? 'rgba(22,163,74,.16)' : isWrongPick ? 'rgba(220,38,38,.14)' : picked ? 'rgba(109,92,255,.16)' : 'transparent',
                      }}>
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold"
                        style={{ background: 'var(--surface-2, rgba(127,127,127,.18))' }}>
                        {String.fromCharCode(65 + oi)}
                      </span>
                      <span className="min-w-0 flex-1">{opt}</span>
                      {isRight && <CheckCircle2 size={17} style={{ color: 'var(--good, #16a34a)' }} />}
                      {isWrongPick && <XCircle size={17} style={{ color: 'var(--bad, #dc2626)' }} />}
                    </button>
                  );
                })}
              </div>
              {submitted && (
                <div className="muted mt-3 text-sm leading-relaxed">
                  <span className="font-bold" style={{ color: 'var(--good, #16a34a)' }}>
                    Right answer: {String.fromCharCode(65 + q.correct_index)}. {q.options[q.correct_index]}
                  </span>
                  {q.explanation && <span> — {q.explanation}</span>}
                  {q.filename && <span className="ml-1 font-semibold">[{q.filename}{q.page ? ` p.${q.page}` : ''}]</span>}
                </div>
              )}
            </div>
          ))}
          {!submitted ? (
            <button className="btn btn-primary" style={{ padding: '11px 16px' }}
              disabled={answered < questions.length}
              onClick={() => setSubmitted(true)}>
              Submit answers ({answered}/{questions.length} answered) — show right options
            </button>
          ) : (
            <button className="btn" style={{ padding: '11px 16px' }}
              onClick={() => { setAnswers({}); setSubmitted(false); }}>
              <RotateCcw size={15} /> Retake this quiz
            </button>
          )}
        </div>
      )}
    </div>
  );
}

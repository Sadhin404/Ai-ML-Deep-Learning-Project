import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarDays, CheckCircle2, Clock, Flame, Play, Plus, Square, Trash2, Trophy } from 'lucide-react';
import { PageHeader, Reveal, useToast } from '../components/ui';

type Plan = { id: string; subject: string; minutes: number; time: string; days: string[] };
type Log = { id: string; subject: string; minutes: number; date: string };
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const KEY = 'documind-study-v1';
const today = () => new Date().toISOString().slice(0, 10);
const fmt = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m}m`);

export default function Study() {
  const { toast } = useToast();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [subject, setSubject] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [time, setTime] = useState('19:00');
  const [days, setDays] = useState<string[]>(['Sat', 'Sun', 'Mon', 'Tue', 'Wed']);
  const [timer, setTimer] = useState<{ subject: string; started: number } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
      setPlans(raw.plans || []); setLogs(raw.logs || []);
    } catch { /* fresh start */ }
  }, []);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify({ plans, logs })); }, [plans, logs]);
  useEffect(() => {
    if (!timer) return;
    const iv = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(iv);
  }, [timer]);

  const addPlan = () => {
    if (!subject.trim()) { toast('Please enter a subject name.', 'err'); return; }
    if (!days.length) { toast('Please select study days.', 'err'); return; }
    setPlans([...plans, { id: String(Date.now()), subject: subject.trim(), minutes, time, days }]);
    setSubject(''); toast('Study schedule added ✓');
  };
  const logStudy = (subj: string, mins: number) => {
    if (mins < 1) return;
    setLogs([...logs, { id: String(Date.now()), subject: subj, minutes: mins, date: today() }]);
    toast(`${subj} — ${fmt(mins)} study session complete ✓`);
  };
  const stopTimer = () => {
    if (!timer) return;
    const mins = Math.max(1, Math.round((Date.now() - timer.started) / 60000));
    logStudy(timer.subject, mins); setTimer(null);
  };

  const last7 = useMemo(() => {
    const out: { date: string; label: string; minutes: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      out.push({ date: iso, label: d.toLocaleDateString('en', { weekday: 'short' }),
                 minutes: logs.filter((l) => l.date === iso).reduce((s, l) => s + l.minutes, 0) });
    }
    return out;
  }, [logs]);
  const todayMins = last7[6]?.minutes || 0;
  const weekMins = last7.reduce((s, d) => s + d.minutes, 0);
  const maxDay = Math.max(60, ...last7.map((d) => d.minutes));
  const streak = useMemo(() => {
    let s = 0;
    for (let i = 0; ; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      if (logs.some((l) => l.date === iso)) s++;
      else if (i === 0) continue;
      else break;
    }
    return s;
  }, [logs]);
  const bySubject = useMemo(() => {
    const m = new Map<string, number>();
    logs.forEach((l) => m.set(l.subject, (m.get(l.subject) || 0) + l.minutes));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [logs]);
  const elapsed = timer ? Math.floor((Date.now() - timer.started) / 1000) : 0;
  void tick;

  return (
    <div>
      <PageHeader title="Study mode" sub="Plan what to study, for how long, and on which days — use the timer and track your progress." />

      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {[
          { label: 'Studied today', value: fmt(todayMins), icon: Clock },
          { label: 'This week', value: fmt(weekMins), icon: CalendarDays },
          { label: 'Study streak', value: `${streak} days`, icon: Flame },
          { label: 'Subjects', value: String(bySubject.length), icon: Trophy },
        ].map((k, i) => (
          <Reveal key={k.label} delay={i * 0.06}>
            <div className="glass lift h-full p-5">
              <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: 'rgba(109,92,255,.14)', color: 'var(--accent)' }}><k.icon size={18} /></span>
              <div className="mt-3 text-[26px] font-extrabold leading-none">{k.value}</div>
              <div className="muted mt-1.5 text-xs font-semibold">{k.label}</div>
            </div>
          </Reveal>
        ))}
      </div>

      <div className="mt-5 grid items-start gap-4 lg:grid-cols-2">
        <section className="glass p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-bold"><Plus size={17} style={{ color: 'var(--accent)' }} /> Create a study schedule</h2>
          <div className="mt-4 grid gap-3.5">
            <div><label className="label">Subject / course</label>
              <input className="input" placeholder="e.g. DSA, DBMS, Physics" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Study duration</label>
                <select className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                  {[15, 30, 45, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{fmt(m)}</option>)}
                </select></div>
              <div><label className="label">Start time</label>
                <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></div>
            </div>
            <div><label className="label">Study days</label>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((d) => (
                  <button key={d} className={`btn btn-sm ${days.includes(d) ? 'btn-primary' : ''}`}
                    onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{d}</button>
                ))}
              </div></div>
            <button className="btn btn-primary" onClick={addPlan}><Plus size={15} /> Add to schedule</button>
          </div>

          <h3 className="mt-6 font-bold">Your schedule</h3>
          {plans.length === 0 ? <p className="muted mt-2 text-sm">No schedule yet. Add your first subject above.</p> : (
            <ul className="mt-3 grid gap-2.5">
              {plans.map((p) => (
                <li key={p.id} className="glass2 flex flex-wrap items-center gap-2.5 px-3.5 py-3 text-sm">
                  <BookOpen size={16} style={{ color: 'var(--accent2)' }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{p.subject}</span>
                    <span className="muted text-xs">{p.days.join(', ')} · {p.time} · {fmt(p.minutes)}</span>
                  </span>
                  {timer?.subject === p.subject
                    ? <button className="btn btn-sm btn-primary" onClick={stopTimer}><Square size={13} /> {String(Math.floor(elapsed / 60)).padStart(2, '0')}:{String(elapsed % 60).padStart(2, '0')} — Stop</button>
                    : <button className="btn btn-sm" disabled={!!timer} onClick={() => setTimer({ subject: p.subject, started: Date.now() })}><Play size={13} /> Start studying</button>}
                  <button className="btn btn-sm" title="Mark as studied today" onClick={() => logStudy(p.subject, p.minutes)}><CheckCircle2 size={14} /></button>
                  <button className="btn btn-sm btn-danger" onClick={() => setPlans(plans.filter((x) => x.id !== p.id))}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>)}
        </section>

        <div className="grid gap-4">
          <section className="glass p-5 sm:p-6">
            <h2 className="font-bold">Progress — last 7 days</h2>
            <p className="muted mt-1 text-sm">How long you studied each day</p>
            <div className="mt-5 flex items-end gap-2.5" style={{ height: 150 }}>
              {last7.map((d) => (
                <div key={d.date} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-[11px] font-bold">{d.minutes ? fmt(d.minutes) : ''}</span>
                  <div className="w-full rounded-t-xl transition-all" title={`${d.date}: ${fmt(d.minutes)}`}
                    style={{ height: `${Math.max(4, (d.minutes / maxDay) * 105)}px`,
                             background: d.date === today() ? 'linear-gradient(180deg,#38bdf8,#6d5cff)' : 'rgba(109,92,255,.45)' }} />
                  <span className="muted text-[11px] font-semibold">{d.label}</span>
                </div>
              ))}
            </div>
          </section>
          <section className="glass p-5 sm:p-6">
            <h2 className="font-bold">Study time by subject</h2>
            {bySubject.length === 0 ? <p className="muted mt-2 text-sm">Your progress will appear here once you start studying.</p> : (
              <ul className="mt-3 grid gap-3">
                {bySubject.map(([subj, mins]) => (
                  <li key={subj}>
                    <div className="flex justify-between text-sm"><span className="font-semibold">{subj}</span><span className="muted font-semibold">{fmt(mins)}</span></div>
                    <div className="progress mt-1.5"><div style={{ width: `${Math.min(100, (mins / Math.max(60, bySubject[0][1])) * 100)}%` }} /></div>
                  </li>
                ))}
              </ul>)}
          </section>
        </div>
      </div>
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Loader2, LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '../auth';
import { Logo, OfflineBanner } from '../components/Layout';
import { useToast } from '../components/ui';

export function LoginPage() { return <AuthForm mode="login" />; }
export function RegisterPage() { return <AuthForm mode="register" />; }

function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { user, loading, login, register, guest } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  if (!loading && user) return <Navigate to="/app" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      if (mode === 'login') await login(email.trim(), password);
      else await register(name.trim(), email.trim(), password);
      toast(mode === 'login' ? 'Welcome back.' : 'Account created — welcome to DocuMind AI.');
      navigate('/app');
    } catch (err: any) { setError(err?.message || 'Authentication failed.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex justify-center"><Logo /></div>
      <OfflineBanner />
      <motion.form initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} onSubmit={submit} className="glass p-6 sm:p-8">
        <h1 className="h2">{mode === 'login' ? 'Sign in' : 'Create your account'}</h1>
        <p className="muted mt-1 text-sm">{mode === 'login' ? 'Access your private document workspace.' : 'Your documents and conversations stay private to you.'}</p>
        <div className="mt-6 grid gap-4">
          {mode === 'register' && (
            <div><label className="label" htmlFor="name">Full name</label>
              <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" placeholder="Your name" /></div>
          )}
          <div><label className="label" htmlFor="email">Email</label>
            <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@university.edu" /></div>
          <div><label className="label" htmlFor="password">Password</label>
            <input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'register' ? 6 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="••••••••" /></div>
        </div>
        {error && <p className="mt-4 rounded-xl px-3.5 py-2.5 text-sm font-medium" style={{ background: 'rgba(220,38,38,.12)', color: 'var(--bad)' }}>{error}</p>}
        <button className="btn btn-primary mt-6 w-full" style={{ padding: '11px 16px' }} disabled={busy}>
          {busy ? <Loader2 className="spin" size={16} /> : mode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
          {mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
        <button type="button" className="btn mt-3 w-full" style={{ padding: '11px 16px' }} disabled={busy}
          onClick={async () => { setBusy(true); try { await guest(); navigate('/app'); } catch (err: any) { setError(err?.message || 'Guest mode failed.'); setBusy(false); } }}>
          Continue as guest — no account needed
        </button>
        <p className="muted mt-5 text-center text-sm">
          {mode === 'login'
            ? <>New to DocuMind AI? <Link to="/register" className="font-bold" style={{ color: 'var(--accent)' }}>Create an account</Link></>
            : <>Already registered? <Link to="/login" className="font-bold" style={{ color: 'var(--accent)' }}>Sign in</Link></>}
        </p>
      </motion.form>
    </div>
  );
}

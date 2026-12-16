import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  BarChart3, BookOpenCheck, BrainCircuit, FileStack, FlaskConical, Gauge, LogOut,
  Menu, MessageSquareText, Users, Moon, Search, Settings as SettingsIcon, Sun, WifiOff, X,
} from 'lucide-react';
import { useAuth, useTheme } from '../auth';
import { api } from '../api';
import { useAdvanced } from '../simpleMode';

export const Logo = () => (
  <Link to="/" className="flex items-center gap-2.5">
    <span className="grid h-9 w-9 flex-none place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(135deg,#2563eb,#6d5cff)' }}>
      <BrainCircuit size={19} />
    </span>
    <span className="leading-tight">
      <span className="block text-[15px] font-extrabold tracking-tight">DocuMind AI</span>
      <span className="muted block text-[10.5px] font-medium">One Intelligent Knowledge Space</span>
    </span>
  </Link>
);

const NAV = [
  { to: '/app', label: 'Dashboard', icon: Gauge, end: true },
  { to: '/app/documents', label: 'Documents', icon: FileStack },
  { to: '/app/chat', label: 'Chat', icon: MessageSquareText },
  { to: '/app/study', label: 'Study mode', icon: BookOpenCheck },
  { to: '/app/research', label: 'Research', advanced: true, icon: BookOpenCheck },
  { to: '/app/about', label: 'About Us', icon: Users },
  { to: '/app/settings', label: 'Settings', icon: SettingsIcon },
];

export function useBackendHealth() {
  const [health, setHealth] = useState<any>(null);
  const [offline, setOffline] = useState(false);
  const check = async () => {
    try { setHealth(await api('/api/health')); setOffline(false); }
    catch { setOffline(true); }
  };
  useEffect(() => { check(); }, []);
  return { health, offline, recheck: check };
}

export function OfflineBanner() {
  const { offline, recheck } = useBackendHealth();
  if (!offline) return null;
  return (
    <div className="mx-auto mb-5 flex max-w-6xl flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm"
      style={{ background: 'rgba(217,119,6,.14)', border: '1px solid rgba(217,119,6,.4)' }}>
      <WifiOff size={17} style={{ color: 'var(--warn)' }} />
      <span className="min-w-0 flex-1">
        <strong>Backend offline.</strong> Start it with{' '}
        <code className="rounded-md px-1.5 py-0.5 text-[12.5px]" style={{ background: 'rgba(130,150,210,.2)' }}>
          uvicorn app.main:app --reload --port 8000
        </code>{' '}from the <code>backend/</code> folder, then retry.
      </span>
      <button className="btn btn-sm" onClick={recheck}>Retry</button>
    </div>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [advanced, setAdvancedMode] = useAdvanced();
  const visibleNav = NAV.filter((n: any) => advanced || !n.advanced);

  const doLogout = async () => { await logout(); navigate('/'); };
  const navList = (
    <nav className="flex flex-col gap-1">
      {visibleNav.map(({ to, label, icon: Icon, end }: any) => (
        <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
          className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}>
          <Icon size={17} /> {label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1500px]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[248px] flex-none flex-col gap-5 overflow-y-auto px-4 py-5 lg:flex"
        style={{ borderRight: '1px solid var(--border)' }}>
        <Logo />
        {navList}
        <div className="mt-auto">
          <label className="mb-3 flex cursor-pointer items-center justify-between px-1 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
            Advanced option
            <input type="checkbox" checked={advanced} onChange={(e) => setAdvancedMode(e.target.checked)} />
          </label>
          <div className="glass px-3.5 py-3">
            <div className="truncate text-sm font-bold">{user?.name || 'Researcher'}</div>
            <div className="muted truncate text-xs">{user?.email}</div>
            <div className="mt-2.5 flex gap-2">
              <button className="btn btn-sm flex-1" onClick={toggle} aria-label="Toggle theme">
                {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />} {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
              <button className="btn btn-sm flex-1" onClick={doLogout}><LogOut size={14} /> Logout</button>
            </div>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Mobile / tablet top bar */}
        <header className="sticky top-0 z-40 flex items-center gap-3 px-4 py-3 backdrop-blur-xl lg:hidden"
          style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <button className="btn btn-sm" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={17} /></button>
          <Logo />
          <button className="btn btn-sm ml-auto" onClick={toggle} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
        </header>

        {open && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-black/55" onClick={() => setOpen(false)} />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} className="absolute left-0 top-0 flex h-full w-[268px] flex-col gap-5 overflow-y-auto px-4 py-5"
              style={{ background: 'var(--surface2)', borderRight: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between"><Logo />
                <button className="btn btn-sm" aria-label="Close menu" onClick={() => setOpen(false)}><X size={16} /></button></div>
              {navList}
              <div className="mt-auto">
                <label className="mb-3 flex cursor-pointer items-center justify-between px-1 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                  Advanced option
                  <input type="checkbox" checked={advanced} onChange={(e) => setAdvancedMode(e.target.checked)} />
                </label>
                <div className="truncate text-sm font-bold">{user?.name}</div>
                <div className="muted truncate text-xs">{user?.email}</div>
                <button className="btn mt-3 w-full" onClick={doLogout}><LogOut size={15} /> Logout</button>
              </div>
            </motion.aside>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6 lg:pb-10">
          <OfflineBanner />
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 12, filter: 'blur(5px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
            <Outlet />
          </motion.div>
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex justify-around px-1 py-2 backdrop-blur-xl lg:hidden"
        style={{ background: 'var(--surface2)', borderTop: '1px solid var(--border)' }}>
        {visibleNav.slice(0, 5).map(({ to, label, icon: Icon, end }: any) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => `flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-[10px] font-semibold ${isActive ? 'text-white' : ''}`}
            style={({ isActive }) => isActive ? { background: 'linear-gradient(120deg,#2563eb,#6d5cff)' } : { color: 'var(--muted)' }}>
            <Icon size={18} />{label.split(' ')[0]}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

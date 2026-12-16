import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from './api';
import type { User } from './types';

interface AuthState { user: User | null; loading: boolean; login: (e: string, p: string) => Promise<void>; register: (n: string, e: string, p: string) => Promise<void>; guest: () => Promise<void>; logout: () => Promise<void> }
const Ctx = createContext<AuthState>({ user: null, loading: true, login: async () => {}, register: async () => {}, guest: async () => {}, logout: async () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const onUnauth = () => setUser(null);
    window.addEventListener('documind-unauthorized', onUnauth);
    (async () => {
      if (!getToken()) { setLoading(false); return; }
      try { const me: any = await api('/api/auth/me'); setUser(me?.user ?? me); }
      catch { setToken(null); setUser(null); }
      finally { setLoading(false); }
    })();
    return () => window.removeEventListener('documind-unauthorized', onUnauth);
  }, []);

  const accept = (data: any, ephemeral = false) => {
    const tok = data?.access_token ?? data?.token;
    if (tok) setToken(tok, ephemeral);
    setUser(data?.user ?? null);
  };
  const login = useCallback(async (email: string, password: string) => { accept(await api('/api/auth/login', { body: { email, password } })); }, []);
  const register = useCallback(async (name: string, email: string, password: string) => { accept(await api('/api/auth/register', { body: { name, email, password } })); }, []);
  const guest = useCallback(async () => { accept(await api('/api/auth/guest', { method: 'POST', body: {} }), true); }, []);
  const logout = useCallback(async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* token cleared regardless */ }
    setToken(null); setUser(null);
  }, []);

  return <Ctx.Provider value={{ user, loading, login, register, guest, logout }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => (localStorage.getItem('documind-theme') === 'light' ? 'light' : 'dark'));
  const setTheme = useCallback((t: 'dark' | 'light') => {
    setThemeState(t);
    localStorage.setItem('documind-theme', t);
    document.documentElement.classList.toggle('dark', t === 'dark');
  }, []);
  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, [theme]);
  return { theme, setTheme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}

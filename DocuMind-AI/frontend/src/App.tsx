import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LOCAL_MODE } from './api';
import { AuthProvider, useAuth } from './auth';
import { ToastProvider, Spinner } from './components/ui';
import { PdfProvider } from './components/PdfViewer';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import { LoginPage, RegisterPage } from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Documents from './pages/Documents';
import Chat from './pages/Chat';
import Research from './pages/Research';
import Search from './pages/Search';
import Analytics from './pages/Analytics';
import Experiments from './pages/Experiments';
import Evaluation from './pages/Evaluation';
import Settings from './pages/Settings';
import Study from './pages/Study';
import About from './pages/About';
import type { ReactNode } from 'react';

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="grid min-h-screen place-items-center"><Spinner label="Loading your workspace…" /></div>;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

const Router = LOCAL_MODE ? HashRouter : BrowserRouter;

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <ToastProvider>
          <PdfProvider>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/about" element={<div className="mx-auto max-w-6xl px-4 py-8"><About /></div>} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/app" element={<Protected><Layout /></Protected>}>
                <Route index element={<Dashboard />} />
                <Route path="documents" element={<Documents />} />
                <Route path="chat" element={<Chat />} />
                <Route path="research" element={<Research />} />
                <Route path="search" element={<Search />} />
                <Route path="analytics" element={<Analytics />} />
                <Route path="experiments" element={<Experiments />} />
                <Route path="evaluation" element={<Evaluation />} />
                <Route path="study" element={<Study />} />
                <Route path="settings" element={<Settings />} />
                <Route path="about" element={<About />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </PdfProvider>
        </ToastProvider>
      </AuthProvider>
    </Router>
  );
}

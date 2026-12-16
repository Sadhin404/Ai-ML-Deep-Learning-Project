import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Loader2, FileWarning, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { apiBlob } from '../api';

interface PdfState { docId: number | string; filename: string; page: number }
const Ctx = createContext<{ openPdf: (docId: number | string, filename: string, page?: number) => void }>({ openPdf: () => {} });
export const usePdf = () => useContext(Ctx);

export function PdfProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PdfState | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(100);
  const urlRef = useRef<string | null>(null);

  const openPdf = useCallback((docId: number | string, filename: string, page = 1) => {
    setState({ docId, filename, page: Math.max(1, page || 1) }); setZoom(100);
  }, []);

  useEffect(() => {
    if (!state) return;
    let cancelled = false;
    setLoading(true); setError(''); setUrl(null);
    apiBlob(`/api/documents/${state.docId}/file`)
      .then((blob) => {
        if (cancelled) return;
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        const u = URL.createObjectURL(blob); urlRef.current = u; setUrl(u);
      })
      .catch((e) => { if (!cancelled) setError(e?.message || 'Could not load the file.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [state?.docId]);

  const close = () => setState(null);
  const isPdf = !state || /\.pdf$/i.test(state.filename) || !/\.(docx|txt)$/i.test(state.filename);

  return (
    <Ctx.Provider value={{ openPdf }}>
      {children}
      <AnimatePresence>
        {state && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[2px]" onClick={close} />
            <motion.aside initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 260 }}
              className="fixed right-0 top-0 z-[71] flex h-full w-full flex-col sm:w-[min(720px,94vw)]"
              style={{ background: 'var(--surface2)', borderLeft: '1px solid var(--border)' }}>
              <div className="flex flex-wrap items-center gap-2 px-4 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">{state.filename}</div>
                  <div className="muted text-xs">Source document{state.page ? ` · page ${state.page}` : ''}</div>
                </div>
                <button className="btn btn-sm" aria-label="Previous page" onClick={() => setState({ ...state, page: Math.max(1, state.page - 1) })}><ChevronLeft size={15} /></button>
                <input className="input" style={{ width: 64, padding: '6px 8px' }} type="number" min={1} value={state.page}
                  onChange={(e) => setState({ ...state, page: Math.max(1, Number(e.target.value) || 1) })} aria-label="Page" />
                <button className="btn btn-sm" aria-label="Next page" onClick={() => setState({ ...state, page: state.page + 1 })}><ChevronRight size={15} /></button>
                <button className="btn btn-sm" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(50, z - 25))}><ZoomOut size={15} /></button>
                <span className="muted text-xs font-semibold">{zoom}%</span>
                <button className="btn btn-sm" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(300, z + 25))}><ZoomIn size={15} /></button>
                <button className="btn btn-sm" aria-label="Close viewer" onClick={close}><X size={16} /></button>
              </div>
              <div className="relative flex-1" style={{ background: 'rgba(0,0,0,.25)' }}>
                {loading && <div className="absolute inset-0 grid place-items-center"><Loader2 className="spin" size={30} /></div>}
                {error && (
                  <div className="grid h-full place-items-center p-8 text-center">
                    <div><FileWarning size={34} className="mx-auto mb-3" style={{ color: 'var(--warn)' }} />
                      <p className="font-semibold">Could not open this document</p><p className="muted mt-1 text-sm">{error}</p></div>
                  </div>
                )}
                {url && isPdf && <iframe key={`${url}-${state.page}-${zoom}`} title={state.filename} src={`${url}#page=${state.page}&zoom=${zoom}`} className="h-full w-full border-0" />}
                {url && !isPdf && (
                  <div className="grid h-full place-items-center p-8 text-center">
                    <div><p className="font-semibold">In-browser preview is available for PDFs.</p>
                      <p className="muted mt-1 text-sm">This is a {state.filename.split('.').pop()?.toUpperCase()} file — download it to view.</p>
                      <a className="btn btn-primary mt-4" href={url} download={state.filename}>Download file</a></div>
                  </div>
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </Ctx.Provider>
  );
}

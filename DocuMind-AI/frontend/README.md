# DocuMind AI — Frontend

React + TypeScript + Vite + Tailwind CSS v4 + Framer Motion + Lucide + Recharts + React Router.

## Run

```bash
cd frontend
npm install
cp .env.example .env   # VITE_API_URL=http://localhost:8000
npm run dev            # http://localhost:5173
npm run build          # type-check + production build into dist/
```

The backend (FastAPI) must be running for data; without it the UI shows a
"Backend offline" banner with the start command instead of fake data.

## Structure

- `src/api.ts` — API client (JWT in `localStorage` key `documind-token`), defensive list parsing, formatters
- `src/auth.tsx` — auth context + theme (`documind-theme`, dark default)
- `src/components/` — `Layout` (sidebar / mobile top bar + bottom nav), `PdfViewer` (citation drawer, `#page=&zoom=`), `ui` (toasts, safe markdown renderer, source chips, reveal/counter)
- `src/pages/` — Landing, Auth, Dashboard, Documents, Chat, Research, Search, Analytics, Experiments, Evaluation, Settings

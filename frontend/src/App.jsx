import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { isAuthed, logout } from './lib/api';
import { ToastProvider } from './components/ui';
import Shell from './components/Shell';
import Login from './pages/Login';
import DemoEntry from './pages/DemoEntry';
import Overview from './pages/Overview';
import Inbox from './pages/Inbox';
import Shipments from './pages/Shipments';
import Studio from './pages/Studio';
import Brands from './pages/Brands';
import Quality from './pages/Quality';
import ChatPage from './pages/ChatPage';
import NotFound from './pages/NotFound';
import { Skeleton } from './components/ui';

// The public site is code-split so the console does not pay for it, and the other way round.
const Landing = lazy(() => import('./pages/Landing'));
const Fallback = () => <div className="page"><Skeleton h={120} r={12} /></div>;

function Console() {
  const [authed, setAuthed] = useState(isAuthed());
  const [params] = useSearchParams();
  useEffect(() => {
    const out = () => setAuthed(false);
    window.addEventListener('rescueai:logout', out);
    return () => window.removeEventListener('rescueai:logout', out);
  }, []);

  if (!authed) {
    // "Try the live demo" links carry ?demo=1: start a demo session without asking for anything.
    return params.get('demo') === '1'
      ? <DemoEntry onSuccess={() => setAuthed(true)} onFail={() => setAuthed(false)} />
      : <Login onSuccess={() => setAuthed(true)} />;
  }
  return (
    <Routes>
      <Route element={<Shell onLogout={() => { logout(); setAuthed(false); }} />}>
        <Route index element={<Overview />} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="shipments" element={<Shipments />} />
        <Route path="studio" element={<Studio />} />
        <Route path="brands" element={<Brands />} />
        <Route path="quality" element={<Quality />} />
        <Route path="*" element={<NotFound inApp />} />
      </Route>
    </Routes>
  );
}

/** Old console URLs (/inbox?c=…, /studio …) keep working: they move under /app with the query intact. */
function LegacyRedirect() {
  const { pathname, search } = useLocation();
  return <Navigate to={`/app${pathname}${search}`} replace />;
}

export default function App() {
  return (
    <ToastProvider>
      <a className="skip-link" href="#main">Skip to content</a>
      <Routes>
        <Route path="/" element={<Suspense fallback={<Fallback />}><Landing /></Suspense>} />
        {/* The customer's chat link works without any login. Existing links keep this path. */}
        <Route path="/chat/:id" element={<ChatPage />} />
        <Route path="/app/*" element={<Console />} />
        {['inbox', 'shipments', 'studio', 'brands', 'quality'].map((p) => (
          <Route key={p} path={`/${p}`} element={<LegacyRedirect />} />
        ))}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </ToastProvider>
  );
}

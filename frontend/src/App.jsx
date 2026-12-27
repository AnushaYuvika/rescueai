import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { getOpsKey, setOpsKey } from './lib/api';
import { ToastProvider } from './components/ui';
import Shell from './components/Shell';
import Login from './pages/Login';
import Inbox from './pages/Inbox';
import Shipments from './pages/Shipments';
import Studio from './pages/Studio';
import Brands from './pages/Brands';
import ChatPage from './pages/ChatPage';
import { Skeleton } from './components/ui';

// recharts is heavy, so the chart pages load on demand
const Overview = lazy(() => import('./pages/Overview'));
const Quality = lazy(() => import('./pages/Quality'));
const Fallback = () => <div className="page"><Skeleton h={118} r={16} /></div>;

function Console() {
  const [authed, setAuthed] = useState(Boolean(getOpsKey()));
  useEffect(() => {
    const out = () => setAuthed(false);
    window.addEventListener('rescueai:logout', out);
    return () => window.removeEventListener('rescueai:logout', out);
  }, []);
  if (!authed) return <Login onSuccess={() => setAuthed(true)} />;
  return (
    <Routes>
      <Route element={<Shell onLogout={() => { setOpsKey(''); setAuthed(false); }} />}>
        <Route index element={<Suspense fallback={<Fallback />}><Overview /></Suspense>} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="shipments" element={<Shipments />} />
        <Route path="studio" element={<Studio />} />
        <Route path="brands" element={<Brands />} />
        <Route path="quality" element={<Suspense fallback={<Fallback />}><Quality /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        {/* The customer's chat link works without the ops key */}
        <Route path="/chat/:id" element={<ChatPage />} />
        <Route path="/*" element={<Console />} />
      </Routes>
    </ToastProvider>
  );
}


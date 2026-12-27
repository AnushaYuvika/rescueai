import { useEffect, useRef } from 'react';
import { startDemoSession, ops, logout, errMessage } from '../lib/api';
import { Icon, Spinner } from '../components/ui';
import { usePageTitle } from '../hooks/usePageTitle';
import WakeBanner from '../components/WakeBanner';
import Logo from '../components/Logo';
import { useState } from 'react';
import Login from './Login';

/** "Try the live demo" lands here: it opens a demo session by itself, no key and no extra click. */
export default function DemoEntry({ onSuccess }) {
  usePageTitle('Starting demo');
  const [failed, setFailed] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        await startDemoSession();
        await ops.ping();
        onSuccess();
      } catch (e) {
        logout();
        setFailed(e?.response?.status === 404 ? 'Demo access is switched off on this server.' : errMessage(e));
      }
    })();
  }, [onSuccess]);

  if (failed) return <Login onSuccess={onSuccess} initialError={failed} />;
  return (
    <div className="auth auth-solo">
      <WakeBanner />
      <div className="auth-card pop-in" role="status" aria-live="polite">
        <Logo to="/" />
        <div className="auth-wait"><Spinner size={20} /> <span>Opening your demo workspace…</span></div>
        <p className="muted small"><Icon name="Info" size={13} /> The first load can take up to a minute if the server was asleep.</p>
      </div>
    </div>
  );
}

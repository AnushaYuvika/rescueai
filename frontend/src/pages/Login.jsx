import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ops, setOpsKey, logout, startDemoSession, errMessage } from '../lib/api';
import { useBackendStatus } from '../lib/status';
import { usePageTitle } from '../hooks/usePageTitle';
import { Icon, Spinner } from '../components/ui';
import Logo from '../components/Logo';
import WakeBanner from '../components/WakeBanner';

const POINTS = [
  ['MessagesSquare', 'Play the customer in English, Hindi, Hinglish or Tamil'],
  ['DatabaseZap', 'Watch the transport system update only after the customer confirms'],
  ['UserRoundCog', 'Take over any conversation as the ops team'],
];

export default function Login({ onSuccess, initialError = '' }) {
  usePageTitle('Sign in');
  const [key, setKey] = useState('');
  const [err, setErr] = useState(initialError);
  const [busy, setBusy] = useState('');
  const [showKey, setShowKey] = useState(false);
  const { phase } = useBackendStatus();

  const enterDemo = async () => {
    setErr('');
    setBusy('demo');
    try {
      await startDemoSession();
      await ops.ping();
      onSuccess();
    } catch (ex) {
      logout();
      setErr(ex?.response?.status === 404 ? 'Demo access is switched off on this server. Ask the team for the ops key.' : errMessage(ex));
    } finally {
      setBusy('');
    }
  };

  const submitKey = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy('key');
    setOpsKey(key.trim());
    try {
      await ops.ping();
      onSuccess();
    } catch (ex) {
      logout();
      setErr(ex?.response?.status === 401 ? 'That key is not right. Check it and try again.' : errMessage(ex));
    } finally {
      setBusy('');
    }
  };

  const waiting = busy && phase === 'waking';

  return (
    <div className="auth">
      <WakeBanner />
      <section className="auth-art">
        <Logo to="/" />
        <div className="auth-art-copy">
          <h2>Give missed deliveries a <em>second chance.</em></h2>
        </div>
        <img src="/rescue/parcel.webp" alt="An orange arrow looping around a parcel" width="520" height="520" />
      </section>

      <section className="auth-panel">
        <div className="auth-card pop-in">
          <div className="auth-logo-mobile"><Logo to="/" /></div>
          <span className="label">Console</span>
          <h1>Open the RescueAI console</h1>
          <p className="muted">Try the product with sandbox data, or sign in with your team's key.</p>

          <button className="btn primary big block" onClick={enterDemo} disabled={Boolean(busy)}>
            {busy === 'demo' ? <Spinner /> : <Icon name="Play" size={16} />}
            {waiting && busy === 'demo' ? 'Waiting for the server to wake up…' : 'Continue as demo user'}
          </button>
          <ul className="auth-points">
            {POINTS.map(([icon, text]) => <li key={text}><Icon name={icon} size={15} />{text}</li>)}
          </ul>

          {err && <div className="error-note" role="alert"><Icon name="TriangleAlert" size={16} /> {err}</div>}

          <hr className="divider" />
          <button className="link-btn" onClick={() => setShowKey((s) => !s)} aria-expanded={showKey} aria-controls="key-form">
            <Icon name={showKey ? 'ChevronDown' : 'ChevronRight'} size={14} /> Dellivery staff: sign in with the ops key
          </button>
          {showKey && (
            <form id="key-form" onSubmit={submitKey} className="fade-in">
              <label className="field">
                <span>Ops key</span>
                <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your ops key" autoComplete="current-password" autoFocus />
              </label>
              <button className="btn block" disabled={!key.trim() || Boolean(busy)}>
                {busy === 'key' ? <Spinner /> : <Icon name="LogIn" size={16} />} Sign in
              </button>
            </form>
          )}
          <p className="auth-foot"><Icon name="Lock" size={12} /> Demo sessions use sandbox data and expire after 12 hours. <Link to="/">Back to site</Link></p>
        </div>
      </section>
    </div>
  );
}



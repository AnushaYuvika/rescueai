import { useState } from 'react';
import { ops, setOpsKey, logout, startDemoSession, errMessage } from '../lib/api';
import { useBackendStatus } from '../lib/status';
import { Icon, Spinner } from '../components/ui';
import WakeBanner from '../components/WakeBanner';

const HIGHLIGHTS = [
  ['MessagesSquare', 'Chat with the assistant as the customer, in 4 languages'],
  ['DatabaseZap', 'Watch the TMS update live, with every write on the timeline'],
  ['UserRoundCog', 'Take over any conversation as the ops team'],
];

export default function Login({ onSuccess }) {
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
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
    <div className="login">
      <WakeBanner />
      <div className="login-card pop-in">
        <div className="logo big"><Icon name="LifeBuoy" size={28} /></div>
        <h1>Dellivery RescueAI</h1>
        <p className="muted">Saves failed deliveries before they become returns, on chat, in the customer's language.</p>

        <button className="btn primary big demo-btn" onClick={enterDemo} disabled={Boolean(busy)}>
          {busy === 'demo' ? <Spinner /> : <Icon name="Play" size={16} />}
          {waiting && busy === 'demo' ? 'Waiting for the server to wake up…' : 'Continue as demo user'}
        </button>
        <ul className="login-points">
          {HIGHLIGHTS.map(([icon, text]) => <li key={text}><Icon name={icon} size={14} />{text}</li>)}
        </ul>

        {err && <div className="error-note" role="alert"><Icon name="TriangleAlert" /> {err}</div>}

        <button className="link-btn" onClick={() => setShowKey((s) => !s)} aria-expanded={showKey}>
          <Icon name={showKey ? 'ChevronDown' : 'ChevronRight'} size={14} /> Dellivery staff: sign in with the ops key
        </button>
        {showKey && (
          <form onSubmit={submitKey} className="fade-in">
            <label className="field">
              <span>Ops key</span>
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your ops key" autoComplete="current-password" autoFocus />
            </label>
            <button className="btn big" disabled={!key.trim() || Boolean(busy)}>
              {busy === 'key' ? <Spinner /> : <Icon name="LogIn" size={16} />} Sign in
            </button>
          </form>
        )}
        <p className="login-foot"><Icon name="Lock" size={12} /> Demo sessions use sandbox data only and expire after 12 hours.</p>
      </div>
    </div>
  );
}

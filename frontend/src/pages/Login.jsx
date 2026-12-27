import { useState } from 'react';
import { ops, setOpsKey, errMessage } from '../lib/api';
import { useBackendStatus } from '../lib/status';
import { Icon, Spinner } from '../components/ui';
import WakeBanner from '../components/WakeBanner';

export default function Login({ onSuccess }) {
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const { phase } = useBackendStatus();

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    setOpsKey(key.trim());
    try {
      await ops.ping();
      onSuccess();
    } catch (ex) {
      setOpsKey('');
      setErr(ex?.response?.status === 401 ? 'That key is not right. Check it and try again.' : errMessage(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <WakeBanner />
      <div className="login-card pop-in">
        <div className="logo big"><Icon name="LifeBuoy" size={28} /></div>
        <h1>Dellivery RescueAI</h1>
        <p className="muted">Save failed deliveries before they become returns. Sign in with the ops key to open the console.</p>
        <form onSubmit={submit}>
          <label className="field">
            <span>Ops key</span>
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your ops key" autoComplete="current-password" autoFocus />
          </label>
          {err && <div className="error-note" role="alert"><Icon name="TriangleAlert" /> {err}</div>}
          <button className="btn primary big" disabled={!key.trim() || busy}>
            {busy ? <Spinner /> : <Icon name="LogIn" size={16} />}
            {busy && phase === 'waking' ? 'Waiting for the server…' : 'Open console'}
          </button>
        </form>
        <p className="login-foot"><Icon name="Lock" size={12} /> The key stays in this browser tab only.</p>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useBackendStatus, setPhase } from '../lib/status';
import { pingHealth } from '../lib/api';
import { Icon } from './ui';

/**
 * Tells the user when the Render backend is asleep and waking up. It probes /api/health; if the
 * server does not answer within a couple of seconds the banner appears with a live timer and keeps
 * probing until the server is up. Every API call also reports here (see lib/api.js).
 */
export default function WakeBanner() {
  const { phase, since } = useBackendStatus();
  const [now, setNow] = useState(() => Date.now());
  const [showReady, setShowReady] = useState(false);
  const wasWaking = useRef(false);

  // initial probe, and probing while waking
  useEffect(() => {
    let cancelled = false;
    let slow;
    (async () => {
      slow = setTimeout(() => !cancelled && phase === 'checking' && setPhase('waking'), 2200);
      const ok = await pingHealth(8000);
      clearTimeout(slow);
      if (!cancelled && ok) setPhase('ready');
    })();
    return () => {
      cancelled = true;
      clearTimeout(slow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== 'waking' && phase !== 'down') return undefined;
    let stop = false;
    const loop = async () => {
      while (!stop) {
        const ok = await pingHealth(8000);
        if (ok && !stop) {
          setPhase('ready');
          return;
        }
        await new Promise((r) => setTimeout(r, 2500));
      }
    };
    loop();
    return () => {
      stop = true;
    };
  }, [phase]);

  useEffect(() => {
    if (phase === 'waking') {
      wasWaking.current = true;
      const t = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(t);
    }
    if (phase === 'ready' && wasWaking.current) {
      wasWaking.current = false;
      setShowReady(true);
      const t = setTimeout(() => setShowReady(false), 2600);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [phase]);

  if (phase === 'waking') {
    const elapsed = Math.max(0, Math.floor((now - since) / 1000));
    const pct = Math.min(95, (elapsed / 60) * 100);
    return (
      <div className="wake waking slide-down" role="status" aria-live="polite">
        <div className="wake-row">
          <span className="wake-spin"><Icon name="Server" size={18} /></span>
          <div>
            <strong>The server is waking up</strong>
            <span className="wake-sub">
              Free hosting puts it to sleep when idle. This usually takes 30 to 60 seconds. Your request will go through automatically.
            </span>
          </div>
          <span className="wake-timer">{elapsed}s</span>
        </div>
        <div className="wake-bar"><span style={{ width: `${pct}%` }} /></div>
      </div>
    );
  }
  if (phase === 'down') {
    return (
      <div className="wake down slide-down" role="alert">
        <div className="wake-row">
          <Icon name="ServerOff" size={18} />
          <div>
            <strong>Cannot reach the server</strong>
            <span className="wake-sub">Still trying in the background. Check your connection or try again in a minute.</span>
          </div>
          <button className="btn ghost sm" onClick={() => setPhase('waking')}>Retry now</button>
        </div>
      </div>
    );
  }
  if (showReady) {
    return (
      <div className="wake ready slide-down" role="status">
        <div className="wake-row">
          <Icon name="CircleCheck" size={18} />
          <strong>Server is awake and ready</strong>
        </div>
      </div>
    );
  }
  return null;
}


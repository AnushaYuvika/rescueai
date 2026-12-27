import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ICONS } from '../lib/icons';
import { OUTCOMES, REASONS, STATUSES } from '../lib/format';
import { ToastCtx } from '../hooks/useToast';

export function Icon({ name, size = 16, ...rest }) {
  const C = ICONS[name] || ICONS.Dot;
  return <C size={size} aria-hidden="true" {...rest} />;
}

export function StatusBadge({ status, pulse = true }) {
  const s = STATUSES[status] || { label: status, tone: 'muted' };
  return (
    <span className={`badge tone-${s.tone}`}>
      {s.tone === 'live' && pulse && <span className="live-dot" />}
      {s.label}
    </span>
  );
}

export function OutcomeBadge({ outcome }) {
  if (!outcome) return null;
  const o = OUTCOMES[outcome] || { label: outcome, tone: 'muted' };
  return <span className={`badge tone-${o.tone}`}>{o.label}</span>;
}

export function ReasonChip({ reason }) {
  const r = REASONS[reason] || { label: reason, icon: 'Dot' };
  return (
    <span className="chip">
      <Icon name={r.icon} size={12} />
      {r.label}
    </span>
  );
}

export function Skeleton({ h = 16, w = '100%', r = 8, style }) {
  return <span className="skeleton" style={{ height: h, width: w, borderRadius: r, ...style }} />;
}

export function Empty({ icon = 'Inbox', title, text, children }) {
  return (
    <div className="empty fade-in">
      <div className="empty-icon">
        <Icon name={icon} size={26} />
      </div>
      <h4>{title}</h4>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function ErrorNote({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="error-note fade-in" role="alert">
      <Icon name="TriangleAlert" />
      <span>{error?.response?.data?.message || error?.message || 'Something went wrong'}</span>
      {onRetry && (
        <button className="btn ghost sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Spinner({ size = 16 }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

// ---- toasts -------------------------------------------------------------------------------------

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, tone = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setItems((l) => [...l, { id, message, tone }]);
    setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 4200);
  }, []);
  const api = useMemo(() => push, [push]);
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast tone-${t.tone}`}>
            <Icon name={t.tone === 'good' ? 'CircleCheck' : t.tone === 'bad' ? 'CircleX' : 'Info'} />
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---- confirm dialog -----------------------------------------------------------------------------
export function Confirm({ open, title, text, confirmLabel = 'Confirm', tone = 'primary', onConfirm, onCancel }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return createPortal(
    <div className="modal-back fade-in" onClick={onCancel}>
      <div className="modal pop-in" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <p>{text}</p>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className={`btn ${tone}`} onClick={onConfirm} autoFocus>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}




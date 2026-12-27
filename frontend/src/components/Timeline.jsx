import { usePoll } from '../hooks/usePoll';
import { ops } from '../lib/api';
import { fmtDateTime, timelineMeta, timeAgo } from '../lib/format';
import { Icon, Skeleton, ErrorNote } from './ui';

export function Timeline({ events = [] }) {
  if (!events.length) return <p className="muted small">No events yet.</p>;
  return (
    <ol className="timeline">
      {events.map((e, i) => {
        const m = timelineMeta(e.type);
        return (
          <li key={e.id || `${e.type}-${e.at}-${i}`} className={`tl tone-${m.tone}`} style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
            <span className="tl-dot"><Icon name={m.icon} size={12} /></span>
            <div className="tl-body">
              <div className="tl-top">
                <strong>{m.label}</strong>
                {e.source && <span className={`src src-${e.source === 'TMS' ? 'tms' : 'app'}`}>{e.source === 'TMS' ? 'TMS' : 'RescueAI'}</span>}
                <time dateTime={e.at} title={fmtDateTime(e.at)}>{timeAgo(e.at)}</time>
              </div>
              {e.detail && <p>{e.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const PAYMENT = { COD: 'Cash on delivery', PREPAID_PENDING: 'Prepaid: payment requested', PREPAID: 'Prepaid: payment received' };
const STATUS = { NDR: 'Delivery failed', REATTEMPT_SCHEDULED: 'Reattempt requested', RTO_CONFIRMED: 'Return confirmed', DELIVERED: 'Delivered' };

/** Live view of one shipment: what the transport system says now, whether we are in sync, and the merged timeline. */
export default function ShipmentPanel({ awb, pollMs = 5000, compact = false, highlight = false }) {
  const { data, error, loading, updatedAt, reload } = usePoll(() => ops.shipmentTimeline(awb), pollMs, [awb]);
  const s = data?.shipment;
  const unreachable = Boolean(data?.tmsError) || (error && !data);
  // Rows the assistant changed, taken from the transport system's own events (no snapshots).
  const changed = (...types) => highlight && Boolean(data?.timeline?.some((e) => e.source === 'TMS' && types.includes(e.type)));
  const upd = (on) => (on ? <span className="upd">Updated</span> : null);
  return (
    <div className="ship-panel">
      <div className="panel-title">
        <Icon name="Truck" size={15} /> Transport system
        <span className="grow" />
        <span className={`sync ${unreachable ? 'bad' : 'ok'}`} role="status">
          <span className="sync-dot" />
          {unreachable ? 'Not reachable' : updatedAt ? `In sync · ${timeAgo(updatedAt)}` : 'Checking'}
        </span>
        <button className="icon-btn" onClick={reload} aria-label="Refresh transport system state" title="Refresh"><Icon name="RefreshCw" size={14} /></button>
      </div>
      {loading && !data && (<><Skeleton h={14} w="70%" /><Skeleton h={14} w="50%" style={{ marginTop: 8 }} /></>)}
      <ErrorNote error={error && !data ? error : null} onRetry={reload} />
      {data?.tmsError && <div className="error-note"><Icon name="TriangleAlert" size={15} /> The transport system did not answer ({data.tmsError}). Showing RescueAI events only.</div>}
      {s && (
        <dl className="kv fade-in">
          <dt>Status</dt><dd className={changed('REATTEMPT_SCHEDULED', 'RTO_CONFIRMED') ? 'changed' : ''}>{STATUS[s.status] || s.status}{upd(changed('REATTEMPT_SCHEDULED', 'RTO_CONFIRMED'))}</dd>
          <dt>Next attempt</dt><dd className={changed('REATTEMPT_SCHEDULED') ? 'changed' : ''}>{s.next_attempt ? `${s.next_attempt.date}, ${s.next_attempt.slot}` : <span className="hint">Not requested</span>}{upd(changed('REATTEMPT_SCHEDULED'))}</dd>
          <dt>Address</dt><dd className={changed('ADDRESS_UPDATED') ? 'changed' : ''}>{[s.address?.line1, s.address?.landmark && `near ${s.address.landmark}`, s.address?.city, s.address?.pincode].filter(Boolean).join(', ')}{upd(changed('ADDRESS_UPDATED'))}</dd>
          <dt>Payment</dt><dd className={changed('PAYMENT_LINK_SENT') ? 'changed' : ''}>{PAYMENT[s.payment_mode] || s.payment_mode}{s.cod_amount ? ` · ₹${s.cod_amount}` : ''}{upd(changed('PAYMENT_LINK_SENT'))}</dd>
          <dt>Messaging</dt><dd>{s.opted_out ? <span className="badge tone-muted">Opted out</span> : 'Allowed'}</dd>
        </dl>
      )}
      {!compact && (
        <>
          <div className="panel-title" style={{ marginTop: 'var(--s-5)' }}><Icon name="History" size={15} /> Timeline</div>
          {data ? <Timeline events={data.timeline} /> : <Skeleton h={60} />}
        </>
      )}
    </div>
  );
}



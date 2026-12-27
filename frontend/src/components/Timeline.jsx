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
          <li key={e.id || `${e.type}-${e.at}-${i}`} className={`tl tone-${m.tone}`} style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
            <span className="tl-dot"><Icon name={m.icon} size={13} /></span>
            <div className="tl-body">
              <div className="tl-top">
                <strong>{m.label}</strong>
                {e.source && <span className={`src src-${e.source === 'TMS' ? 'tms' : 'app'}`}>{e.source === 'TMS' ? 'TMS' : 'RescueAI'}</span>}
                <time title={fmtDateTime(e.at)}>{timeAgo(e.at)}</time>
              </div>
              {e.detail && <p>{e.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const PAYMENT = { COD: 'Cash on delivery', PREPAID_PENDING: 'Prepaid (awaiting payment)', PREPAID: 'Prepaid' };

/** Live view of one shipment: what the TMS currently says, plus the merged event timeline. */
export default function ShipmentPanel({ awb, pollMs = 5000 }) {
  const { data, error, loading, reload } = usePoll(() => ops.shipmentTimeline(awb), pollMs, [awb]);
  const s = data?.shipment;
  return (
    <div className="ship-panel">
      <div className="panel-title">
        <Icon name="Truck" size={15} /> Shipment in TMS
        <span className="grow" />
        <button className="btn ghost sm" onClick={reload} title="Refresh"><Icon name="RefreshCw" size={13} /></button>
      </div>
      {loading && !data && (<><Skeleton h={14} w="70%" /><Skeleton h={14} w="50%" style={{ marginTop: 8 }} /></>)}
      <ErrorNote error={error} onRetry={reload} />
      {data?.tmsError && <div className="error-note"><Icon name="TriangleAlert" /> TMS did not answer ({data.tmsError}). Showing our own events only.</div>}
      {s && (
        <dl className="kv fade-in">
          <dt>Status</dt><dd><span className="mono">{s.status}</span></dd>
          <dt>Next attempt</dt><dd>{s.next_attempt ? `${s.next_attempt.date}, ${s.next_attempt.slot}` : <span className="muted">Not scheduled</span>}</dd>
          <dt>Address</dt><dd>{[s.address?.line1, s.address?.landmark && `near ${s.address.landmark}`, s.address?.city, s.address?.pincode].filter(Boolean).join(', ')}</dd>
          <dt>Payment</dt><dd>{PAYMENT[s.payment_mode] || s.payment_mode}{s.cod_amount ? ` · ₹${s.cod_amount}` : ''}</dd>
          <dt>Messaging</dt><dd>{s.opted_out ? <span className="badge tone-muted">Opted out</span> : 'Allowed'}</dd>
        </dl>
      )}
      <div className="panel-title" style={{ marginTop: 18 }}><Icon name="History" size={15} /> Timeline</div>
      {data ? <Timeline events={data.timeline} /> : <Skeleton h={60} />}
    </div>
  );
}

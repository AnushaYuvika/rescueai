import { Link, useNavigate } from 'react-router-dom';
import { ops } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { usePageTitle } from '../hooks/usePageTitle';
import { OUTCOMES, fmtMinutes, inr, timeAgo } from '../lib/format';
import { Icon, Skeleton, ErrorNote, Empty, ReasonChip } from '../components/ui';

const TONE_VAR = { good: 'var(--good)', info: 'var(--info)', warn: '#c28a1a', muted: 'var(--ink-3)', bad: 'var(--bad)' };

function Stat({ label, value, sub, target }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
      {target && (
        <div className="stat-target" title={target.text}>
          <div className="meter"><i style={{ width: `${Math.min(100, Math.max(2, target.pct))}%` }} className={target.pct > 100 ? 'over' : ''} /></div>
          <span>{target.text}</span>
        </div>
      )}
    </div>
  );
}

function Funnel({ m }) {
  const steps = [
    { label: 'Contacted', v: m.contacted },
    { label: 'Replied', v: m.replied },
    { label: 'Resolved', v: m.resolved },
    { label: 'Recovered', v: m.rescued, accent: true },
  ];
  const max = Math.max(1, m.contacted);
  return (
    <ol className="funnel" aria-label="Recovery funnel">
      {steps.map((s) => (
        <li key={s.label}>
          <span className="funnel-label">{s.label}</span>
          <div className="funnel-track"><i className={s.accent ? 'accent' : ''} style={{ width: `${(s.v / max) * 100}%` }} /></div>
          <span className="funnel-val">{s.v}<small>{m.contacted ? ` · ${Math.round((s.v / max) * 100)}%` : ''}</small></span>
        </li>
      ))}
    </ol>
  );
}

function Outcomes({ byOutcome }) {
  const rows = Object.entries(byOutcome).map(([k, v]) => ({ key: k, label: OUTCOMES[k]?.label || k, tone: OUTCOMES[k]?.tone || 'muted', v })).sort((a, b) => b.v - a.v);
  const total = rows.reduce((s, r) => s + r.v, 0);
  if (!total) return <p className="muted small">Outcomes appear once a customer confirms or closes a conversation.</p>;
  return (
    <>
      <div className="stackbar" role="img" aria-label={rows.map((r) => `${r.label}: ${r.v}`).join(', ')}>
        {rows.map((r) => <i key={r.key} style={{ flex: r.v, background: TONE_VAR[r.tone] }} title={`${r.label}: ${r.v}`} />)}
      </div>
      <ul className="legend">
        {rows.map((r) => (
          <li key={r.key}><i style={{ background: TONE_VAR[r.tone] }} /><span>{r.label}</span><b>{r.v}</b><small>{Math.round((r.v / total) * 100)}%</small></li>
        ))}
      </ul>
    </>
  );
}

/** 14-day trend drawn from real conversations. Hidden until at least two days have activity. */
function Trend({ trend }) {
  const active = trend.filter((d) => d.contacted > 0).length;
  if (active < 2) return <p className="muted small">The trend appears after two days with activity. Today so far: {trend.at(-1)?.contacted ?? 0} contacted.</p>;
  const W = 560, H = 150, PAD = 22, bw = (W - PAD * 2) / trend.length;
  const max = Math.max(...trend.map((d) => d.contacted), 1);
  const y = (v) => H - 24 - (v / max) * (H - 44);
  const label = trend.map((d) => `${d.date}: ${d.contacted} contacted, ${d.recovered} recovered`).join('; ');
  const short = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return (
    <figure className="trend">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Contacted and recovered per day. ${label}`}>
        <line x1={PAD} x2={W - PAD} y1={H - 24} y2={H - 24} stroke="var(--line-strong)" />
        <line x1={PAD} x2={W - PAD} y1={y(max)} y2={y(max)} stroke="var(--line)" strokeDasharray="3 4" />
        <text x={PAD} y={y(max) - 5} className="svg-tick">{max}</text>
        {trend.map((d, i) => {
          const x = PAD + i * bw + bw * 0.16;
          const w = bw * 0.68;
          return (
            <g key={d.date}>
              <rect x={x} y={y(d.contacted)} width={w} height={Math.max(0, H - 24 - y(d.contacted))} rx="2" fill="var(--paper-3)" />
              <rect x={x} y={y(d.recovered)} width={w} height={Math.max(0, H - 24 - y(d.recovered))} rx="2" fill="var(--ink)" />
              <title>{`${short(d.date)}: ${d.contacted} contacted, ${d.recovered} recovered`}</title>
            </g>
          );
        })}
        <text x={PAD} y={H - 6} className="svg-tick">{short(trend[0].date)}</text>
        <text x={W - PAD} y={H - 6} textAnchor="end" className="svg-tick">{short(trend.at(-1).date)}</text>
      </svg>
      <figcaption className="trend-key"><span><i style={{ background: 'var(--paper-3)' }} />Contacted</span><span><i style={{ background: 'var(--ink)' }} />Recovered</span></figcaption>
    </figure>
  );
}

function Reasons({ byReason }) {
  const rows = Object.entries(byReason).map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.k}>
          <ReasonChip reason={r.k} />
          <div className="hbar"><i style={{ width: `${(r.v / max) * 100}%` }} /></div>
          <b>{r.v}</b>
        </li>
      ))}
    </ul>
  );
}

export default function Overview() {
  usePageTitle('Overview');
  const nav = useNavigate();
  const { data: m, error, loading, reload } = usePoll(() => ops.metrics(), 5000);
  const { data: attn } = usePoll(() => ops.conversations({ attention: 'true', excludeEval: 'true', limit: 5 }), 6000);

  if (loading && !m) {
    return (
      <div className="page">
        <Skeleton h={34} w={200} style={{ marginBottom: 24 }} />
        <Skeleton h={120} r={12} />
        <div className="grid-2" style={{ marginTop: 16 }}><Skeleton h={220} r={12} /><Skeleton h={220} r={12} /></div>
      </div>
    );
  }
  if (error && !m) return <div className="page"><ErrorNote error={error} onRetry={reload} /></div>;
  if (!m) return null;

  const tms = m.integration?.tms || {};
  const medianPct = m.medianMinutesToResolve === null ? 0 : (m.medianMinutesToResolve / 120) * 100;
  const costPct = m.cost.perRescuedInr === null ? 0 : (m.cost.perRescuedInr / 10) * 100;
  const empty = m.contacted === 0;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p>Failed deliveries we reached, what customers confirmed, and what it cost. Refreshes every few seconds.</p>
        </div>
        <div className="page-actions">
          <Link className="btn" to="/app/shipments"><Icon name="PackageX" size={15} /> Failed deliveries</Link>
          <Link className="btn primary" to="/app/studio"><Icon name="Clapperboard" size={15} /> Open Demo Studio</Link>
        </div>
      </div>

      <section className={`priority ${attn?.data?.length ? 'has-items' : ''} rise`} aria-labelledby="prio">
        <div className="priority-head">
          <h2 id="prio"><Icon name={attn?.data?.length ? 'Hand' : 'CircleCheck'} size={16} /> {attn?.data?.length ? `Needs your team (${m.needsAttention})` : 'Nothing is waiting on your team'}</h2>
          {attn?.data?.length > 0 && <Link className="link-btn" to="/app/inbox?status=attention">Open inbox <Icon name="ChevronRight" size={14} /></Link>}
        </div>
        {attn?.data?.length ? (
          <ul className="priority-list">
            {attn.data.map((c) => (
              <li key={c.id}>
                <button onClick={() => nav(`/app/inbox?c=${c.id}`)}>
                  <span className="grow"><strong>{c.customerName}</strong> <span className="mono muted">{c.awb}</span></span>
                  <ReasonChip reason={c.reasonCode} />
                  <span className="muted small prio-why">{(c.handoffReason || 'needs review').replace(/_/g, ' ').toLowerCase()}</span>
                  <span className="hint small">{timeAgo(c.lastMessageAt)}</span>
                  <Icon name="ChevronRight" size={15} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Customers who stay silent after one reminder, ask for a person, or stay unclear after three tries show up here.</p>
        )}
      </section>

      <section className="stats rise" aria-label="Key figures" style={{ animationDelay: '60ms' }}>
        <Stat label="Contacted" value={m.contacted} sub={`${m.active} live now`} />
        <Stat label="Reply rate" value={`${m.replyRatePct.toFixed(0)}%`} sub={`${m.replied} customers replied`} />
        <Stat label="Recovered" value={`${m.rescuedPct.toFixed(0)}%`} sub={`${m.rescued} confirmed a fix. The carrier confirms delivery.`} />
        <Stat label="Median time to resolve" value={fmtMinutes(m.medianMinutesToResolve)} sub="From failed attempt" target={{ pct: medianPct, text: 'Target under 2 hours' }} />
        <Stat label="Cost per recovered" value={inr(m.cost.perRescuedInr)} sub={`${inr(m.cost.totalInr)} total`} target={{ pct: costPct, text: 'Budget under ₹10' }} />
      </section>

      {empty ? (
        <div className="card" style={{ marginTop: 16 }}>
          <Empty icon="Rocket" title="No conversations yet" text="Start one from Failed deliveries, or play both sides in the Demo Studio. Figures appear as soon as the first customer replies.">
            <Link className="btn primary" to="/app/studio">Open Demo Studio</Link>
          </Empty>
        </div>
      ) : (
        <div className="grid-2">
          <section className="card rise" style={{ animationDelay: '100ms' }}>
            <h2 className="panel-title"><Icon name="Filter" size={15} /> Recovery funnel</h2>
            <Funnel m={m} />
            <div className="mini-stats">
              <span><b>{m.handedOff}</b> with team</span>
              <span><b>{m.rtoConfirmed}</b> returns requested</span>
              <span><b>{m.optedOut}</b> opted out</span>
              <span><b>{m.remindersSent}</b> reminders</span>
            </div>
          </section>
          <section className="card rise" style={{ animationDelay: '140ms' }}>
            <h2 className="panel-title"><Icon name="ChartPie" size={15} /> Outcomes</h2>
            <Outcomes byOutcome={m.byOutcome} />
          </section>
          <section className="card rise" style={{ animationDelay: '180ms' }}>
            <h2 className="panel-title"><Icon name="ChartBar" size={15} /> Last 14 days</h2>
            <Trend trend={m.trend || []} />
          </section>
          <section className="card rise" style={{ animationDelay: '220ms' }}>
            <h2 className="panel-title"><Icon name="ListChecks" size={15} /> By failure reason</h2>
            <Reasons byReason={m.byReason} />
          </section>
        </div>
      )}

      <section className="card health rise" style={{ animationDelay: '260ms' }}>
        <h2 className="panel-title"><Icon name="Activity" size={15} /> Integration health <span className="hint">since the last server start</span></h2>
        <dl className="health-grid">
          <div><dd>{tms.requests ?? 0}</dd><dt>Transport system requests</dt></div>
          <div><dd>{tms.retries ?? 0}</dd><dt>Retried after errors</dt></div>
          <div><dd>{tms.rateLimited ?? 0}</dd><dt>Rate-limit waits</dt></div>
          <div><dd>{tms.failures ?? 0}</dd><dt>Gave up</dt></div>
          <div><dd>{m.integration?.llm?.calls ?? 0}</dd><dt>AI classifier calls{m.integration?.llm?.enabled ? '' : ' (off)'}</dt></div>
        </dl>
      </section>
    </div>
  );
}


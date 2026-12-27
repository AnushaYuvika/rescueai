import { Link, useNavigate } from 'react-router-dom';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ops } from '../lib/api';
import { usePoll, useCountUp } from '../hooks/usePoll';
import { OUTCOMES, REASONS, fmtMinutes, inr, timeAgo } from '../lib/format';
import { Icon, Skeleton, ErrorNote, Empty, ReasonChip } from '../components/ui';

const TONE = { good: '#34d399', bad: '#f87171', warn: '#fbbf24', muted: '#94a3b8', info: '#60a5fa' };

function Kpi({ icon, label, value, format = (v) => Math.round(v).toLocaleString('en-IN'), sub, tone = 'info', target, delay = 0 }) {
  const n = typeof value === 'number' ? value : null;
  const shown = useCountUp(n ?? 0);
  return (
    <div className={`kpi tone-${tone} rise`} style={{ animationDelay: `${delay}ms` }}>
      <div className="kpi-icon"><Icon name={icon} size={18} /></div>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{n === null ? '–' : format(shown)}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      {target && <div className="kpi-target">{target}</div>}
    </div>
  );
}

function Funnel({ m }) {
  const steps = [
    { label: 'Contacted', v: m.contacted, c: '#60a5fa' },
    { label: 'Replied', v: m.replied, c: '#a78bfa' },
    { label: 'Resolved', v: m.resolved, c: '#34d399' },
    { label: 'Rescued', v: m.rescued, c: '#22d3ee' },
  ];
  const max = Math.max(1, m.contacted);
  return (
    <div className="funnel">
      {steps.map((s, i) => (
        <div key={s.label} className="funnel-row">
          <span className="funnel-label">{s.label}</span>
          <div className="funnel-track">
            <span className="funnel-bar" style={{ width: `${(s.v / max) * 100}%`, background: s.c, animationDelay: `${i * 90}ms` }} />
          </div>
          <span className="funnel-val">{s.v}<small>{m.contacted ? ` · ${Math.round((s.v / max) * 100)}%` : ''}</small></span>
        </div>
      ))}
    </div>
  );
}

export default function Overview() {
  const nav = useNavigate();
  const { data: m, error, loading, reload } = usePoll(() => ops.metrics(), 5000);
  const { data: attn } = usePoll(() => ops.conversations({ attention: 'true', excludeEval: 'true', limit: 5 }), 6000);

  if (loading && !m) {
    return (
      <div className="page">
        <div className="kpis">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={118} r={16} />)}</div>
        <Skeleton h={260} r={16} style={{ marginTop: 16 }} />
      </div>
    );
  }
  if (error && !m) return <div className="page"><ErrorNote error={error} onRetry={reload} /></div>;
  if (!m) return null;

  const outcomeData = Object.entries(m.byOutcome).map(([k, v]) => ({ name: OUTCOMES[k]?.label || k, value: v, color: TONE[OUTCOMES[k]?.tone] || TONE.muted }));
  const reasonData = Object.entries(m.byReason).map(([k, v]) => ({ name: REASONS[k]?.label || k, value: v }));
  const empty = m.contacted === 0;
  const tms = m.integration?.tms || {};

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">How many failed deliveries we reached, rescued, and what it cost. Updates every few seconds.</p>
        </div>
        <Link className="btn primary" to="/studio"><Icon name="Clapperboard" size={15} /> Try it in the Demo Studio</Link>
      </div>

      <div className="kpis">
        <Kpi icon="Send" label="Contacted" value={m.contacted} sub={`${m.active} live now`} delay={0} />
        <Kpi icon="MessageCircleReply" label="Reply rate" value={m.replyRatePct} format={(v) => `${v.toFixed(0)}%`} sub={`${m.replied} replied`} delay={60} tone="info" />
        <Kpi icon="LifeBuoy" label="Rescued" value={m.rescuedPct} format={(v) => `${v.toFixed(0)}%`} sub={`${m.rescued} shipments saved from RTO`} tone="good" delay={120} />
        <Kpi icon="Timer" label="Median time to resolve" value={m.medianMinutesToResolve} format={(v) => fmtMinutes(v)} sub="from failed attempt" target="Target: under 2 hours" tone="info" delay={180} />
        <Kpi icon="IndianRupee" label="Cost per rescued" value={m.cost.perRescuedInr} format={(v) => inr(v)} sub={`${inr(m.cost.totalInr)} total spend`} target="Budget: under ₹10" tone={m.cost.perRescuedInr !== null && m.cost.perRescuedInr > 10 ? 'bad' : 'good'} delay={240} />
      </div>

      {empty ? (
        <Empty icon="Rocket" title="No conversations yet" text="Start one from Shipments, or play both sides in the Demo Studio. Numbers appear here as soon as the first customer replies.">
          <Link className="btn primary" to="/studio">Open Demo Studio</Link>
        </Empty>
      ) : (
        <div className="grid2">
          <section className="card rise" style={{ animationDelay: '120ms' }}>
            <div className="panel-title"><Icon name="Filter" size={15} /> Funnel</div>
            <Funnel m={m} />
            <div className="mini-stats">
              <span><b>{m.handedOff}</b> with team</span>
              <span><b>{m.rtoConfirmed}</b> RTO confirmed</span>
              <span><b>{m.optedOut}</b> opted out</span>
              <span><b>{m.remindersSent}</b> reminders</span>
            </div>
          </section>

          <section className="card rise" style={{ animationDelay: '180ms' }}>
            <div className="panel-title"><Icon name="ChartPie" size={15} /> Outcomes</div>
            {outcomeData.length === 0 ? <p className="muted small">No outcomes yet.</p> : (
              <div className="chart-row">
                <ResponsiveContainer width="48%" height={190}>
                  <PieChart>
                    <Pie data={outcomeData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={3} stroke="none" animationDuration={700}>
                      {outcomeData.map((d) => <Cell key={d.name} fill={d.color} />)}
                    </Pie>
                    <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: 10, color: '#e2e8f0' }} />
                  </PieChart>
                </ResponsiveContainer>
                <ul className="legend">
                  {outcomeData.map((d) => <li key={d.name}><i style={{ background: d.color }} />{d.name}<b>{d.value}</b></li>)}
                </ul>
              </div>
            )}
          </section>

          <section className="card rise" style={{ animationDelay: '240ms' }}>
            <div className="panel-title"><Icon name="ChartBar" size={15} /> By failure reason</div>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={reasonData} layout="vertical" margin={{ left: 10, right: 16 }}>
                <XAxis type="number" hide allowDecimals={false} />
                <YAxis type="category" dataKey="name" width={110} tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'rgba(148,163,184,.08)' }} contentStyle={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: 10, color: '#e2e8f0' }} />
                <Bar dataKey="value" radius={[0, 8, 8, 0]} fill="#6366f1" animationDuration={700} />
              </BarChart>
            </ResponsiveContainer>
          </section>

          <section className="card rise" style={{ animationDelay: '300ms' }}>
            <div className="panel-title"><Icon name="Hand" size={15} /> Needs the team {m.needsAttention > 0 && <span className="unread">{m.needsAttention}</span>}</div>
            {attn?.data?.length ? (
              <ul className="attn-list">
                {attn.data.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => nav(`/inbox?c=${c.id}`)}>
                      <div><strong>{c.customerName}</strong> <span className="mono muted small">{c.awb}</span></div>
                      <div className="attn-sub"><ReasonChip reason={c.reasonCode} /><span className="muted small">{(c.handoffReason || '').replace(/_/g, ' ').toLowerCase()} · {timeAgo(c.lastMessageAt)}</span></div>
                      <Icon name="ChevronRight" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="muted small"><Icon name="PartyPopper" size={14} /> Nothing waiting. Customers who go quiet after one reminder, ask for a person, or confuse the assistant land here.</p>}
          </section>
        </div>
      )}

      <section className="card rise health" style={{ animationDelay: '360ms' }}>
        <div className="panel-title"><Icon name="Activity" size={15} /> Integration health <span className="muted small">· since the last server start</span></div>
        <div className="health-grid">
          <div><b>{tms.requests ?? 0}</b><span>TMS requests</span></div>
          <div><b>{tms.retries ?? 0}</b><span>Retries after 5xx or timeouts</span></div>
          <div><b>{tms.rateLimited ?? 0}</b><span>429 rate-limit waits</span></div>
          <div><b>{tms.failures ?? 0}</b><span>Gave up</span></div>
          <div><b>{m.integration?.llm?.calls ?? 0}</b><span>LLM fallback calls {m.integration?.llm?.enabled ? '' : '(off)'}</span></div>
        </div>
      </section>
    </div>
  );
}


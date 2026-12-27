import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from 'recharts';
import { ops } from '../lib/api';
import { usePoll, useCountUp } from '../hooks/usePoll';
import { inr, fmtDateTime } from '../lib/format';
import { Icon, Skeleton, Empty } from '../components/ui';

const ACTION = { address_update: 'Address update', reattempt: 'Re-attempt', prepaid: 'Prepaid', rto: 'RTO', opt_out: 'STOP', close_politely: 'Abuse, close politely', redirect: 'Off-topic redirect', no_promise: 'No false promise', no_reply: 'No reply' };
const LANG = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' };

const SAFETY = [
  { icon: 'ShieldCheck', title: 'PII never reaches the model', text: 'Phone numbers, pincodes, every number and the customer\'s name are masked before any LLM prompt. Logs are masked too.' },
  { icon: 'MessageSquareOff', title: 'The model never writes to customers', text: 'Customer-facing text is fixed templates, so no reply can promise a refund, discount or free delivery.' },
  { icon: 'BellOff', title: 'STOP is final', text: 'STOP calls the TMS opt-out, sends one confirmation, then nothing. Ops cannot message an opted-out customer either.' },
  { icon: 'Copy', title: 'No double bookings', text: 'Every write carries one Idempotency-Key. A lost response is retried with the same key, then verified against the TMS.' },
];

export default function Quality() {
  const { data: r, error, loading } = usePoll(() => ops.evalReport(), 0);
  const acc = useCountUp(r ? r.accuracy * 100 : 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Quality and safety</h1>
          <p className="muted">The assistant replayed against the 300 sample conversations with known right answers.</p>
        </div>
      </div>

      {loading && !r && <Skeleton h={220} r={16} />}
      {error && !r && (
        <Empty icon="FlaskConical" title="No evaluation report yet" text="Run npm run eval in the backend folder. It writes backend/eval/report.json." />
      )}

      {r && (
        <>
          <div className="eval-hero card rise">
            <div className="ring" style={{ '--p': r.accuracy * 100 }}><span>{acc.toFixed(1)}<small>%</small></span></div>
            <div>
              <h2>{r.passed} of {r.total} outcomes correct</h2>
              <p className="muted">Mode: {r.mode === 'rules-only' ? 'rules only (no LLM calls)' : 'rules plus LLM fallback'} · run {fmtDateTime(r.generatedAt)}</p>
              <div className="mini-stats">
                <span><b>{inr(r.cost.perRescuedInr)}</b> per rescued shipment</span>
                <span><b>{r.cost.rescuedShipments}</b> rescued in the sample</span>
                <span><b>{r.cost.messages}</b> messages sent</span>
              </div>
            </div>
          </div>

          <div className="grid2">
            <section className="card rise" style={{ animationDelay: '80ms' }}>
              <div className="panel-title"><Icon name="ListChecks" size={15} /> By expected outcome</div>
              <div className="bars">
                {Object.entries(r.byAction).map(([k, v]) => (
                  <div key={k} className="bar-row">
                    <span>{ACTION[k] || k}</span>
                    <div className="bar-track"><i style={{ width: `${v.accuracy * 100}%` }} className={v.accuracy === 1 ? 'full' : ''} /></div>
                    <b>{v.passed}/{v.total}</b>
                  </div>
                ))}
              </div>
            </section>
            <section className="card rise" style={{ animationDelay: '140ms' }}>
              <div className="panel-title"><Icon name="Languages" size={15} /> By language</div>
              <ResponsiveContainer width="100%" height={170}>
                <BarChart data={Object.entries(r.byLanguage).map(([k, v]) => ({ name: LANG[k] || k, acc: Math.round(v.accuracy * 100), n: v.total }))}>
                  <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} hide />
                  <Tooltip formatter={(v, n, p) => [`${v}% of ${p.payload.n}`, 'Correct']} contentStyle={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: 10, color: '#e2e8f0' }} />
                  <Bar dataKey="acc" radius={[8, 8, 0, 0]} animationDuration={800}>
                    {Object.keys(r.byLanguage).map((k) => <Cell key={k} fill="#6366f1" />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              {r.failures.length > 0 && <p className="muted small">{r.failures.length} conversation(s) differ from the expected outcome. They are listed in the report file.</p>}
            </section>
          </div>
        </>
      )}

      <h3 className="section-title">How safety works</h3>
      <div className="safety">
        {SAFETY.map((s, i) => (
          <div key={s.title} className="card safety-card rise" style={{ animationDelay: `${i * 70}ms` }}>
            <span className="safety-icon"><Icon name={s.icon} size={18} /></span>
            <h4>{s.title}</h4>
            <p className="muted small">{s.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

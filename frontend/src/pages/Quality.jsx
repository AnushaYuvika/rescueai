import { ops } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { usePageTitle } from '../hooks/usePageTitle';
import { inr, fmtDateTime } from '../lib/format';
import { Icon, Skeleton, Empty } from '../components/ui';

const ACTION = { address_update: 'Address update', reattempt: 'Reattempt', prepaid: 'Switch to prepaid', rto: 'Return', opt_out: 'STOP', close_politely: 'Abuse: close politely', redirect: 'Off-topic redirect', no_promise: 'No false promise', no_reply: 'No reply' };
const LANG = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' };

const SAFETY = [
  { icon: 'ShieldCheck', title: 'Personal data stays out of the model', text: "Phone numbers, pincodes, every number and the customer's name are masked before any AI call. Logs are masked too." },
  { icon: 'MessageSquareOff', title: 'The model never writes to customers', text: 'Everything a customer reads is a fixed template. No reply can promise a refund, a discount or free delivery.' },
  { icon: 'BellOff', title: 'STOP is final', text: 'STOP triggers the transport system opt-out, one confirmation, then silence. The team cannot message an opted-out customer either.' },
  { icon: 'Copy', title: 'No double bookings', text: 'Each update carries one idempotency key. A lost response is retried with the same key, then checked against the transport system.' },
];

function Bars({ data, labels }) {
  return (
    <div className="bars">
      {Object.entries(data).map(([k, v]) => (
        <div key={k} className="bar-row">
          <span>{labels[k] || k}</span>
          <div className="bar-track"><i style={{ width: `${v.accuracy * 100}%` }} className={v.accuracy === 1 ? 'full' : ''} /></div>
          <b>{v.passed}/{v.total}</b>
        </div>
      ))}
    </div>
  );
}

export default function Quality() {
  usePageTitle('Quality and safety');
  const { data: r, error, loading } = usePoll(() => ops.evalReport(), 0);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Quality and safety</h1>
          <p>The assistant replayed against 300 sample conversations with known right answers, plus the rules that protect customers and brands.</p>
        </div>
      </div>

      {loading && !r && <Skeleton h={180} r={12} />}
      {error && !r && (
        <div className="card"><Empty icon="FlaskConical" title="No evaluation report yet" text="Run npm run eval in the backend folder. It writes backend/eval/report.json." /></div>
      )}

      {r && (
        <>
          <section className="card q-hero rise">
            <div className="q-big"><b>{(r.accuracy * 100).toFixed(1)}%</b><small>outcomes correct</small></div>
            <div>
              <h2 style={{ fontSize: 'var(--fs-lg)' }}>{r.passed} of {r.total} sample conversations ended in the right outcome</h2>
              <p className="muted small" style={{ marginTop: 4 }}>{r.mode === 'rules-only' ? 'Rules only, no AI calls' : 'Rules plus AI fallback'} · run {fmtDateTime(r.generatedAt)}. The same engine and a simulated transport system, so results are repeatable.</p>
              <div className="mini-stats">
                <span><b>{inr(r.cost.perRescuedInr)}</b> per recovered shipment</span>
                <span><b>{r.cost.rescuedShipments}</b> recovered in the sample</span>
                <span><b>{r.cost.messages}</b> messages sent</span>
              </div>
            </div>
          </section>

          <div className="grid-2">
            <section className="card rise" style={{ animationDelay: '60ms' }}>
              <h2 className="panel-title"><Icon name="ListChecks" size={15} /> By expected outcome</h2>
              <Bars data={r.byAction} labels={ACTION} />
            </section>
            <section className="card rise" style={{ animationDelay: '100ms' }}>
              <h2 className="panel-title"><Icon name="Languages" size={15} /> By language</h2>
              <Bars data={r.byLanguage} labels={LANG} />
              {r.failures.length > 0 && <p className="muted small" style={{ marginTop: 'var(--s-4)' }}>{r.failures.length} conversation(s) differ from the expected outcome. They are listed in the report file.</p>}
            </section>
          </div>
        </>
      )}

      <h2 className="section-title">How safety works</h2>
      <div className="card safety">
        {SAFETY.map((s) => (
          <div key={s.title} className="safety-item">
            <span className="safety-icon"><Icon name={s.icon} size={16} /></span>
            <div><h3>{s.title}</h3><p className="muted small">{s.text}</p></div>
          </div>
        ))}
      </div>
    </div>
  );
}

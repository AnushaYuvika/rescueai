import { useState } from 'react';
import { ops, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { Icon, Skeleton, ErrorNote, Spinner } from '../components/ui';
import { useToast } from '../hooks/useToast';

const ACTION_LABEL = { reattempt: 'Re-attempt', address: 'Address fix', prepaid: 'Prepaid switch', rto: 'RTO' };
const TONE_HELP = { friendly: 'Warm greeting, plain words', formal: 'Dear customer, polite and measured', concise: 'No greeting, straight to the point' };

function BrandCard({ b, options, onSaved }) {
  const toast = useToast();
  const [cfg, setCfg] = useState(b);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify([cfg.tone, cfg.allowedActions, cfg.languages, cfg.reminderAfterMinutes]) !== JSON.stringify([b.tone, b.allowedActions, b.languages, b.reminderAfterMinutes]);

  const toggle = (key, v) => setCfg((c) => ({ ...c, [key]: c[key].includes(v) ? c[key].filter((x) => x !== v) : [...c[key], v] }));

  const save = async () => {
    if (!cfg.languages.length) return toast('Keep at least one language', 'bad');
    setSaving(true);
    try {
      await ops.saveBrand(b.brand, { tone: cfg.tone, allowedActions: cfg.allowedActions, languages: cfg.languages, reminderAfterMinutes: cfg.reminderAfterMinutes });
      toast(`${b.brand} saved. New conversations use it straight away.`, 'good');
      onSaved();
    } catch (e) {
      toast(errMessage(e), 'bad');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card brand rise">
      <div className="brand-head">
        <span className="brand-avatar">{b.brand.slice(0, 1)}</span>
        <h3>{b.brand}</h3>
        {dirty && <span className="badge tone-warn">Unsaved</span>}
      </div>

      <div className="field-label">Tone</div>
      <div className="seg full">
        {options.tones.map((t) => <button key={t} className={cfg.tone === t ? 'on' : ''} onClick={() => setCfg({ ...cfg, tone: t })}>{t}</button>)}
      </div>
      <p className="muted small">{TONE_HELP[cfg.tone]}</p>

      <div className="field-label">What the assistant may do</div>
      <div className="toggles">
        {options.actions.map((a) => (
          <button key={a} className={`toggle ${cfg.allowedActions.includes(a) ? 'on' : ''}`} onClick={() => toggle('allowedActions', a)} aria-pressed={cfg.allowedActions.includes(a)}>
            <Icon name={cfg.allowedActions.includes(a) ? 'Check' : 'X'} size={12} /> {ACTION_LABEL[a]}
          </button>
        ))}
      </div>

      <div className="field-label">Languages</div>
      <div className="toggles">
        {options.languages.map((l) => (
          <button key={l} className={`toggle ${cfg.languages.includes(l) ? 'on' : ''}`} onClick={() => toggle('languages', l)} aria-pressed={cfg.languages.includes(l)}>
            <Icon name={cfg.languages.includes(l) ? 'Check' : 'X'} size={12} /> {l}
          </button>
        ))}
      </div>

      <button className="btn primary" onClick={save} disabled={!dirty || saving}>{saving ? <Spinner /> : <Icon name="Save" size={15} />} Save</button>
    </div>
  );
}

export default function Brands() {
  const { data, error, loading, reload } = usePoll(() => ops.brands(), 0);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Brand settings</h1>
          <p className="muted">Each brand sets its own tone, allowed actions and languages. Refunds, discounts and free delivery are never offered, whatever the brand setting.</p>
        </div>
      </div>
      <ErrorNote error={error} onRetry={reload} />
      {loading && !data && <div className="brands">{[0, 1, 2].map((i) => <Skeleton key={i} h={300} r={16} />)}</div>}
      {data && (
        <div className="brands">
          {data.data.map((b) => <BrandCard key={`${b.brand}-${b.tone}-${b.allowedActions.join()}-${b.languages.join()}`} b={b} options={data.options} onSaved={reload} />)}
        </div>
      )}
      {data && data.data.length === 0 && <p className="muted">Brands appear here once shipments are synced.</p>}
    </div>
  );
}


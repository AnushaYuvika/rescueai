import { useMemo, useState } from 'react';
import { ops, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { Icon, Skeleton, ErrorNote, Spinner, Empty } from '../components/ui';

const ACTIONS = {
  reattempt: ['Schedule a reattempt', 'Ask for a new day and slot, then request the reattempt.'],
  address: ['Correct the address', 'Collect house number, landmark and pincode. The pincode is checked first.'],
  prepaid: ['Switch to prepaid', 'Offer online payment and send the payment link. Never a discount.'],
  rto: ['Request a return', 'After the customer confirms once that they do not want the order.'],
};
const TONES = {
  friendly: ['Friendly', 'Hi Asha, this is Dellivery about your order. We could not reach you. When should we try again?'],
  formal: ['Formal', 'Dear Asha, this is Dellivery regarding your order. Our courier could not reach you. When may we try again?'],
  concise: ['Concise', 'This is Dellivery about your order. Courier could not reach you. When should we try again?'],
};
const LANG_NOTE = { English: 'English', Hindi: 'Hindi (Devanagari)', Hinglish: 'Hinglish (Roman script)', Tamil: 'Tamil' };

const same = (a, b) => JSON.stringify([a.tone, a.allowedActions, a.languages]) === JSON.stringify([b.tone, b.allowedActions, b.languages]);

function Switch({ on, onChange, label }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)} />;
}

export default function Brands() {
  usePageTitle('Brand settings');
  const toast = useToast();
  const { data, error, loading, reload } = usePoll(() => ops.brands(), 0);
  const [selected, setSelected] = useState(null);
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(false);

  const brands = useMemo(() => data?.data || [], [data]);
  const current = brands.find((b) => b.brand === (selected || brands[0]?.brand));
  const draft = current ? edits[current.brand] || current : null;
  const dirty = current && draft && !same(draft, current);
  const options = data?.options;

  const patch = (p) => setEdits((e) => ({ ...e, [current.brand]: { ...draft, ...p } }));
  const toggle = (key, v) => patch({ [key]: draft[key].includes(v) ? draft[key].filter((x) => x !== v) : [...draft[key], v] });

  const save = async () => {
    if (!draft.languages.length) return toast('Keep at least one language', 'bad');
    setSaving(true);
    try {
      await ops.saveBrand(current.brand, { tone: draft.tone, allowedActions: draft.allowedActions, languages: draft.languages, reminderAfterMinutes: draft.reminderAfterMinutes });
      toast(`${current.brand} saved. New conversations use it straight away.`, 'good');
      setEdits((e) => { const n = { ...e }; delete n[current.brand]; return n; });
      await reload();
    } catch (e) {
      toast(errMessage(e), 'bad');
    } finally {
      setSaving(false);
    }
  };

  const discard = () => setEdits((e) => { const n = { ...e }; delete n[current.brand]; return n; });
  const groups = useMemo(() => brands.map((b) => ({ ...b, edited: edits[b.brand] && !same(edits[b.brand], b) })), [brands, edits]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Brand settings</h1>
          <p>Each brand sets its own tone, the actions the assistant may take and the languages it uses. Safety rules apply to every brand and cannot be switched off.</p>
        </div>
      </div>

      <ErrorNote error={error} onRetry={reload} />
      {loading && !data && <div className="brand-layout"><Skeleton h={320} r={12} /><Skeleton h={520} r={12} /></div>}
      {data && brands.length === 0 && <div className="card"><Empty icon="Tags" title="No brands yet" text="Brands appear here once failed deliveries are synced from the transport system." /></div>}

      {current && draft && (
        <div className="brand-layout">
          <nav className="card brand-list" aria-label="Brands">
            {groups.map((b) => (
              <button key={b.brand} className={`brand-row ${b.brand === current.brand ? 'on' : ''}`} onClick={() => setSelected(b.brand)} aria-current={b.brand === current.brand ? 'true' : undefined}>
                <span className="brand-avatar" aria-hidden="true">{b.brand.slice(0, 1)}</span>
                <span className="grow"><strong className="truncate">{b.brand}</strong><small>{(edits[b.brand] || b).tone}</small></span>
                {b.edited && <span className="badge tone-warn">Unsaved</span>}
              </button>
            ))}
          </nav>

          <div className="settings">
            <div className="card flush">
              <section className="setting">
                <div><h3>Tone</h3><p className="muted">How the assistant greets and phrases the opening message.</p></div>
                <div className="tones" role="radiogroup" aria-label="Tone">
                  {options.tones.map((t) => (
                    <button key={t} role="radio" aria-checked={draft.tone === t} className={`tone-card ${draft.tone === t ? 'on' : ''}`} onClick={() => patch({ tone: t })}>
                      <strong>{TONES[t]?.[0] || t}</strong>
                      <q>{TONES[t]?.[1]}</q>
                    </button>
                  ))}
                </div>
              </section>

              <section className="setting">
                <div><h3>Allowed actions</h3><p className="muted">What the assistant may do for this brand. If a customer asks for something switched off, the chat goes to your team.</p></div>
                <div className="action-rows">
                  {options.actions.map((a) => (
                    <div key={a} className="action-row">
                      <div><strong>{ACTIONS[a]?.[0] || a}</strong><small>{ACTIONS[a]?.[1]}</small></div>
                      <Switch on={draft.allowedActions.includes(a)} onChange={() => toggle('allowedActions', a)} label={ACTIONS[a]?.[0] || a} />
                    </div>
                  ))}
                </div>
              </section>

              <section className="setting">
                <div><h3>Languages</h3><p className="muted">Languages the assistant may use with this brand's customers.</p></div>
                <div>
                  <div className="toggles" role="group" aria-label="Languages">
                    {options.languages.map((l) => (
                      <button key={l} type="button" aria-pressed={draft.languages.includes(l)} className={`toggle ${draft.languages.includes(l) ? 'on' : ''}`} onClick={() => toggle('languages', l)}>
                        <Icon name={draft.languages.includes(l) ? 'Check' : 'Plus'} size={13} /> {LANG_NOTE[l] || l}
                      </button>
                    ))}
                  </div>
                  {!draft.languages.length && <p className="field-help" style={{ color: 'var(--bad)' }}>Keep at least one language.</p>}
                </div>
              </section>

              <section className="setting">
                <div><h3>Always on</h3><p className="muted">Safety rules for every brand.</p></div>
                <ul className="fixed-rules">
                  <li><Icon name="Lock" size={14} /> Nothing is sent to the transport system until the customer confirms.</li>
                  <li><Icon name="Lock" size={14} /> Refunds, discounts and free delivery are never offered.</li>
                  <li><Icon name="Lock" size={14} /> STOP ends all messages, in any state.</li>
                  <li><Icon name="Lock" size={14} /> Phone numbers and names are masked before any AI call.</li>
                </ul>
              </section>
            </div>

            {dirty && (
              <div className="savebar" role="region" aria-label="Unsaved changes">
                <Icon name="Info" size={16} />
                <span className="grow">Unsaved changes for <strong>{current.brand}</strong></span>
                <button className="btn ghost sm" onClick={discard} disabled={saving}>Discard</button>
                <button className="btn primary sm" onClick={save} disabled={saving}>{saving ? <Spinner /> : <Icon name="Save" size={14} />} Save changes</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


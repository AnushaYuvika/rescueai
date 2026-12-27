import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ops, errMessage } from '../lib/api';
import { LANGUAGES, REASONS } from '../lib/format';
import { usePoll } from '../hooks/usePoll';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import ChatWindow from '../components/ChatWindow';
import ShipmentPanel from '../components/Timeline';
import VoiceCall from '../components/VoiceCall';
import { Icon, Spinner, StatusBadge, OutcomeBadge } from '../components/ui';

// One-tap customer lines per scenario and language, so a demo never depends on typing.
const SAY = {
  CUSTOMER_NOT_REACHABLE: {
    English: ['Sorry I missed the call. Please come tomorrow evening.', 'STOP', 'What is the cricket score today?', 'You people are useless idiots'],
    Hinglish: ['Main ghar pe nahi tha, parso subah theek hai', 'STOP', 'Aaj match kaun jeeta?', 'Pagal ho kya, baar baar message kyun'],
    Hindi: ['हाँ चाहिए, कल दोपहर में आ जाइए।', 'STOP', 'आज मैच कौन जीता?'],
    Tamil: ['ஆம் வேண்டும். நாளை மாலை வாருங்கள்.', 'STOP', 'இன்று மேட்ச் யார் ஜெயித்தார்?'],
  },
  FUTURE_DELIVERY_REQUESTED: {
    English: ['I was travelling. Deliver day after tomorrow in the evening please', 'Please come on Sunday morning'],
    Hinglish: ['Main ghar pe nahi tha, kal dopahar theek hai', 'Sunday ko bhej do'],
    Hindi: ['माफ़ कीजिए, फ़ोन बंद था। कल शाम को भेज दीजिए।', 'रविवार सुबह भेज दीजिए'],
    Tamil: ['மன்னிக்கவும், போன் எடுக்கவில்லை. நாளை மாலை அனுப்புங்கள்.', 'ஞாயிறு காலை வாருங்கள்'],
  },
  ADDRESS_ISSUE: {
    English: ['The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038', 'The address is wrong. It is Plot 9, Lane 4, Shivaji Colony, near Hanuman temple, pincode 64101', 'Sorry, it is 641012'],
    Hinglish: ['Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102', 'Sorry, 411021 hai'],
    Hindi: ['पता गलत है। Plot 9, Lane 4, Shivaji Colony, Reliance Fresh के पास, पिनकोड 110016'],
    Tamil: ['முகவரி தவறு. B-17, Green Park Extension, Hanuman temple அருகில், பின்கோடு 600020'],
  },
  COD_NOT_READY: {
    English: ['I did not have cash. Can I pay online instead?', 'Give me 20% discount and I will accept it', 'Send me a UPI link, I will pay now'],
    Hinglish: ['Cash nahi tha. Online pay kar sakta hoon kya?', 'Discount do toh le lunga'],
    Hindi: ['नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?', 'छूट दो तो ले लूँगा।'],
    Tamil: ['பணம் இல்லை. ஆன்லைனில் செலுத்தலாமா?', 'தள்ளுபடி கொடுத்தால் வாங்குகிறேன்.'],
  },
  CUSTOMER_REFUSED: {
    English: ['I never ordered this. Cancel it.', "I don't want it anymore, return it"],
    Hinglish: ['Maine order hi nahi kiya. Cancel karo', 'Nahi chahiye ab, wapas le jao'],
    Hindi: ['मैंने यह ऑर्डर नहीं किया। रद्द कीजिए।', 'अब नहीं चाहिए, वापस ले जाइए।'],
    Tamil: ['நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.', 'இனி வேண்டாம், திருப்பி அனுப்புங்கள்.'],
  },
};

const STORY = {
  CUSTOMER_NOT_REACHABLE: 'Ask for a new day and slot, read it back, then request the reattempt.',
  FUTURE_DELIVERY_REQUESTED: 'Sundays and dates beyond 3 days are declined with valid options.',
  ADDRESS_ISSUE: 'A bad pincode is rejected before anything is sent to the transport system.',
  COD_NOT_READY: 'Offer prepaid with a payment link. Discount requests are never promised.',
  CUSTOMER_REFUSED: 'Confirm once, then request the return. No arguing.',
};

// What the tracker shows, and which real timeline event completes each step.
const STEPS = [
  { key: 'detected', label: 'Failed delivery detected', types: ['NDR_RECEIVED', 'CONVERSATION_STARTED'] },
  { key: 'contacted', label: 'Customer contacted', types: ['CONVERSATION_STARTED'] },
  { key: 'understood', label: 'Issue understood', types: ['INTENT', 'PROPOSAL'] },
  { key: 'confirmed', label: 'Customer confirmed', types: ['CUSTOMER_CONFIRMED'] },
  { key: 'updated', label: 'Transport system updated', types: ['TMS_WRITE_OK'] },
  { key: 'tracked', label: 'Resolution tracked', types: ['RESOLVED', 'OPTED_OUT', 'CLOSED_ABUSE', 'ESCALATED', 'HANDOFF'] },
];

function Tracker({ timeline = [], status }) {
  const seen = new Set(timeline.map((t) => t.type));
  const failed = seen.has('TMS_WRITE_FAILED') && !seen.has('TMS_WRITE_OK');
  const finished = status && status !== 'ACTIVE';
  // First step not yet seen is "current" (or "failed" if the transport system rejected the update).
  const firstTodo = STEPS.findIndex((s) => !s.types.some((t) => seen.has(t)));
  const rows = STEPS.map((s, i) => {
    if (s.types.some((t) => seen.has(t))) return { ...s, state: 'done' };
    if (finished) return { ...s, state: 'skipped' };
    if (i === firstTodo) return { ...s, state: failed && s.key === 'updated' ? 'failed' : 'current' };
    return { ...s, state: 'todo' };
  });  const doneCount = rows.filter((r) => r.state === 'done').length;
  return (
    <ol className="tracker" aria-label="Resolution progress">
      {rows.map((r, i) => (
        <li key={r.key} className={`trk ${r.state}`} aria-current={r.state === 'current' ? 'step' : undefined} style={{ '--i': i }}>
          <span className="trk-dot">
            {r.state === 'done' && <Icon name="Check" size={12} />}
            {r.state === 'failed' && <Icon name="X" size={12} />}
            {r.state === 'current' && <span className="trk-pulse" />}
          </span>
          <span className="trk-label">{r.label}</span>
          <span className="trk-state">{r.state === 'done' ? 'Done' : r.state === 'current' ? 'Now' : r.state === 'failed' ? 'Failed' : r.state === 'skipped' ? 'Not needed' : ''}</span>
        </li>
      ))}
      <li className="trk-sr sr-only">{doneCount} of {rows.length} steps complete</li>
    </ol>
  );
}

function RunBar({ id, onCall }) {
  const { data } = usePoll(() => ops.conversation(id), 2000, [id]);
  const c = data?.conversation;
  if (!c) return null;
  return (
    <div className="runbar">
      <StatusBadge status={c.status} />
      {c.outcome && <OutcomeBadge outcome={c.outcome} />}
      {c.status === 'ACTIVE' && c.stage && <span className="chip"><Icon name="Workflow" size={12} />{c.stage.toLowerCase()}{c.goal ? ` · ${c.goal.toLowerCase()}` : ''}</span>}
      <span className="grow" />
      {c.status === 'ACTIVE' && (
        <button className="btn sm" onClick={onCall} title="The customer ignored the chat. Call them."><Icon name="PhoneCall" size={13} /> Call the customer</button>
      )}
      <Link className="btn ghost sm" to={`/app/inbox?c=${c.id}`}>Open in inbox <Icon name="ChevronRight" size={13} /></Link>
    </div>
  );
}

export default function Studio() {
  usePageTitle('Demo Studio');
  const toast = useToast();
  const [params] = useSearchParams();
  const [reason, setReason] = useState(REASONS[params.get('scenario')] ? params.get('scenario') : 'CUSTOMER_NOT_REACHABLE');
  const [lang, setLang] = useState(LANGUAGES.some((l) => l.id === params.get('lang')) ? params.get('lang') : 'English');
  const [name, setName] = useState('Asha Verma');
  const [starting, setStarting] = useState(false);
  const [conv, setConv] = useState(null);
  const [calling, setCalling] = useState(false);

  const run = conv ? { reason: conv.reason, lang: conv.lang } : { reason, lang };
  const lines = useMemo(() => SAY[run.reason]?.[run.lang] || [], [run.reason, run.lang]);

  const start = async () => {
    setStarting(true);
    try {
      const l = LANGUAGES.find((x) => x.id === lang);
      const r = await ops.demoStart({ reason_code: reason, language: l.code, customer_name: name || 'Demo Customer' });
      const qs = r.conversation.chatPath.split('?')[1];
      setConv({ id: r.conversation.id, awb: r.conversation.awb, token: new URLSearchParams(qs).get('token'), name: r.conversation.customerName, lang, reason });
    } catch (e) {
      toast(errMessage(e), 'bad');
    } finally {
      setStarting(false);
    }
  };

  const { data: live } = usePoll(() => (conv ? ops.conversation(conv.id) : Promise.resolve(null)), 2000, [conv?.id]);

  return (
    <div className="page studio">
      <div className="page-head">
        <div>
          <span className="label">Live sandbox</span>
          <h1 style={{ marginTop: 10 }}>Demo Studio</h1>
          <p>Play the customer. Watch RescueAI understand the request, ask for confirmation and update the transport system. Every run creates a real failed delivery in the sandbox.</p>
        </div>
        {conv && (
          <div className="page-actions">
            <button className="btn" onClick={start} disabled={starting}>{starting ? <Spinner /> : <Icon name="RotateCcw" size={15} />} Replay scenario</button>
            <button className="btn ghost" onClick={() => setConv(null)}><Icon name="X" size={15} /> Reset</button>
          </div>
        )}
      </div>

      <div className={`stage ${conv ? 'running' : ''}`}>
        <section className="card stage-setup rise" aria-label="Scenario setup">
          <h2 className="panel-title"><Icon name="Clapperboard" size={15} /> 1. Pick a scenario</h2>
          <div className="scenarios" role="radiogroup" aria-label="Scenario">
            {Object.entries(REASONS).map(([k, v]) => (
              <button key={k} role="radio" aria-checked={reason === k} className={`scenario ${reason === k ? 'on' : ''}`} onClick={() => setReason(k)} disabled={Boolean(conv)}>
                <span className="scenario-icon"><Icon name={v.icon} size={16} /></span>
                <span><strong>{v.label}</strong><small>{v.hint}</small></span>
              </button>
            ))}
          </div>
          <p className="story"><Icon name="Lightbulb" size={14} /> {STORY[reason]}</p>

          <h2 className="panel-title" style={{ marginTop: 'var(--s-5)' }}><Icon name="Languages" size={15} /> 2. Customer language</h2>
          <div className="seg full" role="radiogroup" aria-label="Customer language">
            {LANGUAGES.map((l) => (
              <button key={l.id} role="radio" aria-checked={lang === l.id} className={lang === l.id ? 'on' : ''} onClick={() => setLang(l.id)} disabled={Boolean(conv)} lang={l.code === 'hi' ? 'hi' : l.code === 'ta' ? 'ta' : undefined}>{l.label}</button>
            ))}
          </div>
          <label className="field">
            <span>Customer name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} disabled={Boolean(conv)} />
          </label>
          <button className="btn primary big block" onClick={start} disabled={starting || Boolean(conv)}>
            {starting ? <Spinner /> : <Icon name="Play" size={16} />} {conv ? 'Running' : 'Start conversation'}
          </button>
        </section>

        <section className="stage-phone rise" style={{ animationDelay: '80ms' }} aria-label="Customer's phone">
          {conv ? (
            <>
              <div className="phone">
                <div className="phone-notch" aria-hidden="true" />
                <ChatWindow key={conv.id} id={conv.id} token={conv.token} compact suggestions={lines} />
              </div>
              <RunBar id={conv.id} onCall={() => setCalling(true)} />
              {calling && <VoiceCall conversationId={conv.id} customerName={conv.name} suggestions={lines} onClose={() => setCalling(false)} />}
            </>
          ) : (
            <div className="phone ghost">
              <div className="phone-notch" aria-hidden="true" />
              <div className="phone-empty">
                <Icon name="MessageCircle" size={30} />
                <p>The customer's chat appears here</p>
                <small>Tap a suggested line to reply as the customer, or type your own.</small>
              </div>
            </div>
          )}
        </section>

        <section className="card stage-live rise" style={{ animationDelay: '160ms' }} aria-label="Live resolution">
          <h2 className="panel-title"><Icon name="Eye" size={15} /> Live resolution</h2>
          {conv ? (
            <>
              <Tracker timeline={live?.timeline} status={live?.conversation?.status} />
              <div className="divider" />
              <ShipmentPanel awb={conv.awb} pollMs={2500} highlight />
            </>
          ) : (
            <div className="muted small stage-idle">
              <p>Each step appears here as it happens:</p>
              <ol className="idle-steps">{STEPS.map((s) => <li key={s.key}>{s.label}</li>)}</ol>
              <p className="hint">Nothing reaches the transport system until the customer confirms.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}



import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ops, errMessage } from '../lib/api';
import { LANGUAGES, REASONS } from '../lib/format';
import ChatWindow from '../components/ChatWindow';
import ShipmentPanel from '../components/Timeline';
import VoiceCall from '../components/VoiceCall';
import { Icon, Spinner, StatusBadge, OutcomeBadge } from '../components/ui';
import { useToast } from '../hooks/useToast';
import { usePoll } from '../hooks/usePoll';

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
    Hindi: ['माफ़ कीजिए, फ़ोन बंद था। कल शाम को भेज दीजिए।'],
    Tamil: ['மன்னிக்கவும், போன் எடுக்கவில்லை. நாளை மாலை அனுப்புங்கள்.'],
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
    English: ["I never ordered this. Cancel it.", "I don't want it anymore, return it"],
    Hinglish: ['Maine order hi nahi kiya. Cancel karo', 'Nahi chahiye ab, wapas le jao'],
    Hindi: ['मैंने यह ऑर्डर नहीं किया। रद्द कीजिए।', 'अब नहीं चाहिए, वापस ले जाइए।'],
    Tamil: ['நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.', 'இனி வேண்டாம், திருப்பி அனுப்புங்கள்.'],
  },
};

const STORY = {
  CUSTOMER_NOT_REACHABLE: 'Customer did not pick up. Ask for a new day and slot, read it back, then book the re-attempt.',
  FUTURE_DELIVERY_REQUESTED: 'Customer wants a later day. Sundays and dates beyond 3 days are refused with valid options.',
  ADDRESS_ISSUE: 'Collect house number, landmark and a 6-digit pincode. A bad pincode is rejected before any TMS write.',
  COD_NOT_READY: 'No cash at the door. Offer prepaid with a payment link. Discount requests are never promised.',
  CUSTOMER_REFUSED: 'Never ordered or does not want it. Confirm once, then RTO. No arguing.',
};

function LiveStatus({ id, lines }) {
  const { data, reload } = usePoll(() => ops.conversation(id), 2500, [id]);
  const [calling, setCalling] = useState(false);
  const c = data?.conversation;
  if (!c) return null;
  return (
    <div className="studio-status">
      {calling && <VoiceCall conversationId={id} customerName={c.customerName} suggestions={lines} onClose={() => { setCalling(false); reload(); }} />}
      <StatusBadge status={c.status} />
      {c.outcome && <OutcomeBadge outcome={c.outcome} />}
      {c.stage && c.status === 'ACTIVE' && <span className="chip"><Icon name="Workflow" size={12} />{c.stage.toLowerCase()}{c.goal ? ` · ${c.goal.toLowerCase()}` : ''}</span>}
      {c.status === 'ACTIVE' && (
        <button className="btn warn sm" onClick={() => setCalling(true)} title="The customer ignored the chat. Call them."><Icon name="PhoneCall" size={13} /> Simulate voice call</button>
      )}
      <Link className="btn ghost sm" to={`/inbox?c=${c.id}`}>Open in inbox <Icon name="ChevronRight" size={13} /></Link>
    </div>
  );
}

export default function Studio() {
  const toast = useToast();
  const [reason, setReason] = useState('CUSTOMER_NOT_REACHABLE');
  const [lang, setLang] = useState('English');
  const [name, setName] = useState('Asha Verma');
  const [starting, setStarting] = useState(false);
  const [conv, setConv] = useState(null);

  const start = async () => {
    setStarting(true);
    try {
      const l = LANGUAGES.find((x) => x.id === lang);
      const r = await ops.demoStart({ reason_code: reason, language: l.code === 'en' ? 'en' : l.code, customer_name: name || 'Demo Customer' });
      const [path, qs] = r.conversation.chatPath.split('?');
      setConv({ id: r.conversation.id, awb: r.conversation.awb, token: new URLSearchParams(qs).get('token'), chatPath: path + '?' + qs, lang, reason });
      toast('New failed delivery created in the TMS. The assistant has messaged the customer.', 'good');
    } catch (e) {
      toast(errMessage(e), 'bad');
    } finally {
      setStarting(false);
    }
  };

  const lines = SAY[conv?.reason || reason]?.[conv?.lang || lang] || [];

  return (
    <div className="page studio">
      <div className="page-head">
        <div>
          <h1>Demo Studio</h1>
          <p className="muted">Play the customer on the left, watch the assistant and the TMS react on the right. Each run creates a fresh failed delivery in the sandbox.</p>
        </div>
      </div>

      <div className="studio-grid">
        <section className="card studio-setup rise">
          <div className="panel-title"><Icon name="Clapperboard" size={15} /> 1. Pick a scenario</div>
          <div className="scenarios">
            {Object.entries(REASONS).map(([k, v]) => (
              <button key={k} className={`scenario ${reason === k ? 'on' : ''}`} onClick={() => setReason(k)}>
                <span className="scenario-icon"><Icon name={v.icon} size={18} /></span>
                <span><strong>{v.label}</strong><small>{v.hint}</small></span>
              </button>
            ))}
          </div>
          <p className="story"><Icon name="Lightbulb" size={14} /> {STORY[reason]}</p>
          <div className="panel-title" style={{ marginTop: 16 }}><Icon name="Languages" size={15} /> 2. Customer language</div>
          <div className="langs">
            {LANGUAGES.map((l) => (
              <button key={l.id} className={`lang ${lang === l.id ? 'on' : ''}`} onClick={() => setLang(l.id)}>
                <span>{l.label}</span><small>{l.sample}</small>
              </button>
            ))}
          </div>
          <label className="field">
            <span>Customer name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          </label>
          <button className="btn primary big" onClick={start} disabled={starting}>
            {starting ? <Spinner /> : <Icon name="Play" size={16} />} {conv ? 'Start a new run' : 'Start conversation'}
          </button>
        </section>

        <section className="studio-phone rise" style={{ animationDelay: '80ms' }}>
          {conv ? (
            <>
              <div className="phone">
                <div className="phone-notch" />
                <ChatWindow key={conv.id} id={conv.id} token={conv.token} compact suggestions={lines} />
              </div>
              <div className="phone-foot">
                <LiveStatus id={conv.id} lines={lines} />
                <a className="small" href={conv.chatPath} target="_blank" rel="noreferrer"><Icon name="ExternalLink" size={12} /> Open as the customer's link</a>
              </div>
            </>
          ) : (
            <div className="phone ghost">
              <div className="phone-notch" />
              <div className="phone-empty"><Icon name="MessageCircle" size={34} /><p>The customer's chat appears here.</p><small>Chips above the keyboard give one-tap replies for the scenario.</small></div>
            </div>
          )}
        </section>

        <section className="card studio-behind rise" style={{ animationDelay: '160ms' }}>
          <div className="panel-title"><Icon name="Eye" size={15} /> Behind the scenes</div>
          {conv ? <ShipmentPanel awb={conv.awb} pollMs={2500} /> : (
            <div className="muted small">
              <p>Every step lands here: the TMS record, what the assistant understood, the read-back, and the write-back with its idempotency key.</p>
              <ul className="bullets">
                <li>Nothing is written to the TMS until the customer says yes.</li>
                <li>A retry after a lost response never books twice.</li>
                <li>STOP is honoured immediately and permanently.</li>
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}



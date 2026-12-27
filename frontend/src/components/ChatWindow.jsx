import { useCallback, useEffect, useRef, useState } from 'react';
import { chatApi, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { fmtClock, scriptLang } from '../lib/format';
import { Icon, Spinner } from './ui';
import { Mark } from './Logo';

// Chrome strings the customer sees outside the assistant's messages, in their language.
const T = {
  English: { confirm: 'Yes, correct', change: 'No, change it', placeholder: 'Type a message', allSet: 'All set', online: 'Online', typing: 'Typing…', team: 'Support team is here', ended: 'Chat ended', optedOut: 'You opted out. No more messages will be sent.', over: 'This conversation has ended.', note: 'We will never ask for card details or promise refunds or discounts.', send: 'Send', issue: 'Delivery issue', waiting: 'Awaiting reply', done: 'Resolved', withTeam: 'With support' },
  Hinglish: { confirm: 'Haan sahi hai', change: 'Nahi, badlo', placeholder: 'Message likhein', allSet: 'Ho gaya', online: 'Online', typing: 'Likh raha hai…', team: 'Support team yahan hai', ended: 'Chat khatam', optedOut: 'Aapne opt out kiya hai. Ab koi message nahi bheja jayega.', over: 'Ye conversation khatam ho gayi hai.', note: 'Hum kabhi card details nahi maangte aur refund ya discount ka vaada nahi karte.', send: 'Bhejein', issue: 'Delivery issue', waiting: 'Jawab chahiye', done: 'Ho gaya', withTeam: 'Support ke paas' },
  Hindi: { confirm: 'हाँ, सही है', change: 'नहीं, बदलें', placeholder: 'संदेश लिखें', allSet: 'हो गया', online: 'ऑनलाइन', typing: 'लिख रहे हैं…', team: 'सपोर्ट टीम यहाँ है', ended: 'चैट समाप्त', optedOut: 'आपने सदस्यता छोड़ दी है। अब कोई संदेश नहीं भेजा जाएगा।', over: 'यह बातचीत समाप्त हो गई है।', note: 'हम कभी कार्ड की जानकारी नहीं माँगते और रिफंड या छूट का वादा नहीं करते।', send: 'भेजें', issue: 'डिलीवरी समस्या', waiting: 'जवाब चाहिए', done: 'हल हो गया', withTeam: 'सपोर्ट के पास' },
  Tamil: { confirm: 'ஆம், சரி', change: 'இல்லை, மாற்று', placeholder: 'செய்தியை எழுதுங்கள்', allSet: 'முடிந்தது', online: 'ஆன்லைன்', typing: 'தட்டச்சு செய்கிறது…', team: 'ஆதரவுக் குழு இங்கே உள்ளது', ended: 'அரட்டை முடிந்தது', optedOut: 'நீங்கள் குழுவிலகிவிட்டீர்கள். இனி செய்தி அனுப்பப்படாது.', over: 'இந்த உரையாடல் முடிந்துவிட்டது.', note: 'நாங்கள் கார்டு விவரங்களைக் கேட்க மாட்டோம்; பணத் திரும்பப் பெறுதல் அல்லது தள்ளுபடி பற்றி உறுதி அளிக்க மாட்டோம்.', send: 'அனுப்பு', issue: 'டெலிவரி சிக்கல்', waiting: 'பதில் தேவை', done: 'தீர்ந்தது', withTeam: 'ஆதரவுக் குழுவிடம்' },
};
const DONE = {
  RESCHEDULED: { English: 'Reattempt requested. The courier will confirm on the day.', Hinglish: 'Dobara delivery maangi gayi hai. Courier din par confirm karega.', Hindi: 'दोबारा डिलीवरी का अनुरोध किया गया है। कूरियर उस दिन पुष्टि करेगा।', Tamil: 'மீண்டும் டெலிவரிக்குக் கோரப்பட்டுள்ளது. கூரியர் அன்றைய தினம் உறுதிப்படுத்துவார்.' },
  ADDRESS_UPDATED: { English: 'Address updated. The courier has been asked to re-attempt.', Hinglish: 'Address update ho gaya. Courier se dobara delivery ke liye kaha gaya hai.', Hindi: 'पता अपडेट हो गया। कूरियर से दोबारा डिलीवरी के लिए कहा गया है।', Tamil: 'முகவரி புதுப்பிக்கப்பட்டது. மீண்டும் டெலிவரி செய்ய கூரியரிடம் கேட்கப்பட்டுள்ளது.' },
  PREPAID_SWITCHED: { English: 'Payment requested. Delivery continues once payment is received.', Hinglish: 'Payment maangi gayi hai. Payment milne ke baad delivery aage badhegi.', Hindi: 'भुगतान का अनुरोध किया गया है। भुगतान मिलने के बाद डिलीवरी आगे बढ़ेगी।', Tamil: 'பணம் செலுத்தக் கோரப்பட்டுள்ளது. பணம் கிடைத்த பிறகு டெலிவரி தொடரும்.' },
  RTO_CONFIRMED: { English: 'Return requested. The order goes back to the seller.', Hinglish: 'Return maanga gaya hai. Order seller ko wapas jayega.', Hindi: 'वापसी का अनुरोध किया गया है। ऑर्डर विक्रेता को वापस जाएगा।', Tamil: 'திருப்பி அனுப்பக் கோரப்பட்டுள்ளது. ஆர்டர் விற்பனையாளருக்குத் திரும்பும்.' },
};

const ISSUE = {
  CUSTOMER_NOT_REACHABLE: { English: 'Customer unavailable', Hinglish: 'Aap tak pahunch nahi paye', Hindi: 'संपर्क नहीं हो पाया', Tamil: 'தொடர்பு கொள்ள முடியவில்லை' },
  ADDRESS_ISSUE: { English: 'Address problem', Hinglish: 'Address mein dikkat', Hindi: 'पते में समस्या', Tamil: 'முகவரிச் சிக்கல்' },
  COD_NOT_READY: { English: 'Cash not ready', Hinglish: 'Cash ready nahi tha', Hindi: 'नकद तैयार नहीं था', Tamil: 'பணம் தயாராக இல்லை' },
  CUSTOMER_REFUSED: { English: 'Order not accepted', Hinglish: 'Order accept nahi hua', Hindi: 'ऑर्डर स्वीकार नहीं हुआ', Tamil: 'ஆர்டர் ஏற்கப்படவில்லை' },
  FUTURE_DELIVERY_REQUESTED: { English: 'Delivery on another day', Hinglish: 'Dusre din delivery', Hindi: 'दूसरे दिन डिलीवरी', Tamil: 'வேறு நாளில் டெலிவரி' },
};
const asksConfirmation = (t = '') => /\bYES\b|हाँ लिखें|ஆம் என்று/.test(t);

function Linkify({ text }) {
  return text.split(/(https?:\/\/[^\s]+)/g).map((p, i) =>
    /^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a> : <span key={i}>{p}</span>,
  );
}

/**
 * The customer's side: a mobile-first chat. `suggestions` are optional demo shortcuts so a presenter
 * can play the customer with one tap. They are labelled as demo controls and only shown in the Studio.
 */
export default function ChatWindow({ id, token, compact = false, suggestions = [], onActivity }) {
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState([]);
  const [err, setErr] = useState('');
  const bodyRef = useRef(null);
  const stickRef = useRef(true);

  const { data, error, reload } = usePoll(() => chatApi.get(id, token), 2500, [id, token]);
  const messages = data?.messages || [];
  const chat = data?.chat;
  const lang = chat?.language || 'English';
  const t = T[lang] || T.English;

  const all = [...messages, ...pending.filter((p) => !messages.some((m) => m.sender === 'CUSTOMER' && m.text === p.text && Math.abs(new Date(m.at) - new Date(p.at)) < 20000))];
  const last = [...messages].reverse().find((m) => m.sender !== 'CUSTOMER');
  const closed = chat && ['OPTED_OUT', 'CLOSED'].includes(chat.status);
  const resolved = chat?.status === 'RESOLVED' && DONE[chat.outcome];
  const showConfirm = chat?.status === 'ACTIVE' && last?.sender === 'AGENT' && asksConfirmation(last.text) && !sending;

  useEffect(() => {
    const el = bodyRef.current;
    if (el && stickRef.current) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [all.length, sending, resolved]);

  const onScroll = () => {
    const el = bodyRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const send = useCallback(async (text) => {
    const v = String(text ?? '').trim();
    if (!v || sending) return;
    setErr('');
    setDraft('');
    setSending(true);
    stickRef.current = true;
    const optimistic = { id: `tmp-${Date.now()}`, sender: 'CUSTOMER', text: v, at: new Date().toISOString(), tmp: true };
    setPending((p) => [...p, optimistic]);
    try {
      await chatApi.send(id, token, v);
      await new Promise((r) => setTimeout(r, 350));
      await reload();
      onActivity?.();
    } catch (e) {
      setErr(errMessage(e, 'Message not sent. Try again.'));
    } finally {
      setPending((p) => p.filter((x) => x.id !== optimistic.id));
      setSending(false);
    }
  }, [id, token, sending, reload, onActivity]);

  if (error?.response?.status === 404) {
    return (
      <div className={`cc ${compact ? 'compact' : ''}`}>
        <div className="cc-notfound">
          <Icon name="LinkOff" size={28} />
          <h1>This chat link is not valid</h1>
          <p>Please use the link we sent you.</p>
        </div>
      </div>
    );
  }

  const status = sending ? t.typing : chat?.humanTakeover ? t.team : closed ? t.ended : t.online;
  const reasonLabel = chat?.reasonCode ? ISSUE[chat.reasonCode]?.[lang] || ISSUE[chat.reasonCode]?.English : null;
  const chip = chat?.status === 'RESOLVED' ? t.done : chat?.status === 'HANDED_OFF' ? t.withTeam : t.waiting;
  let lastDay = '';

  return (
    <div className={`cc ${compact ? 'compact' : ''}`}>
      <header className="cc-head">
        <span className="cc-mark"><Mark size={34} /></span>
        <div className="cc-title">
          <strong>RescueAI <span>for Dellivery</span></strong>
          <span className="cc-status"><i className={`cc-dot ${sending ? 'typing' : ''}`} />{status}</span>
        </div>
        <Icon name="ShieldCheck" size={18} title="Verified delivery assistant" />
      </header>

      {chat && (
        <div className="cc-context" aria-label="Delivery details">
          <Icon name="Package" size={16} />
          <div className="cc-context-main">
            <strong>{chat.brand || 'Your order'}</strong>
            <span className="mono">{chat.awb}</span>
            {reasonLabel && <span className="cc-context-issue">{t.issue}: <b lang={scriptLang(reasonLabel)}>{reasonLabel}</b></span>}
          </div>
          <span className={`cc-chip ${chat.status === 'RESOLVED' ? 'good' : chat.status === 'HANDED_OFF' ? 'warn' : ''}`}>{chip}</span>
        </div>
      )}
      <div className="cc-body" ref={bodyRef} onScroll={onScroll} role="log" aria-live="polite" aria-label="Conversation" tabIndex={0}>
        {!data && !error && <div className="cc-loading"><Spinner size={22} /></div>}
        {chat && <p className="cc-note"><Icon name="Lock" size={11} /> {t.note}</p>}

        {all.map((m) => {
          const day = new Date(m.at).toDateString();
          const sep = day !== lastDay;
          lastDay = day;
          const dayLabel = day === new Date().toDateString() ? 'Today' : day;
          if (m.sender === 'SYSTEM') {
            return <div key={m.id}>{sep && <div className="cc-day">{dayLabel}</div>}<div className="cc-system pop-in">{m.text}</div></div>;
          }
          const mine = m.sender === 'CUSTOMER';
          return (
            <div key={m.id}>
              {sep && <div className="cc-day">{dayLabel}</div>}
              <div className={`cc-row ${mine ? 'mine' : 'theirs'}`}>
                <div className={`cc-bubble pop-in ${mine ? 'mine' : 'theirs'} ${m.sender === 'HUMAN' ? 'human' : ''} ${m.kind === 'REMINDER' ? 'reminder' : ''}`}>
                  {m.sender === 'HUMAN' && <span className="cc-author"><Icon name="UserRound" size={12} /> Dellivery support</span>}
                  {m.kind === 'REMINDER' && <span className="cc-author"><Icon name="BellRing" size={12} /> Reminder</span>}
                  {m.channel === 'voice' && <span className="cc-author"><Icon name="PhoneCall" size={12} /> On call</span>}
                  <span className="cc-text" lang={scriptLang(m.text)}><Linkify text={m.text} /></span>
                  <span className="cc-meta">
                    {fmtClock(m.at)}
                    {mine && <Icon name={m.tmp ? 'Check' : 'CheckCheck'} size={13} />}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
        {sending && (
          <div className="cc-row theirs"><div className="cc-bubble theirs typing" role="status" aria-label="Assistant is typing"><i /><i /><i /></div></div>
        )}
        {resolved && (
          <div className="cc-done pop-in" role="status">
            <Icon name="CircleCheck" size={22} />
            <div><strong>{t.allSet}</strong><p lang={scriptLang(DONE[chat.outcome][lang])}>{DONE[chat.outcome][lang] || DONE[chat.outcome].English}</p></div>
          </div>
        )}
      </div>

      {err && <div className="cc-err" role="alert">{err}</div>}

      {showConfirm && !closed && (
        <div className="cc-confirm">
          <button className="cc-btn primary" onClick={() => send(t.confirm)} lang={scriptLang(t.confirm)}><Icon name="Check" size={16} /> {t.confirm}</button>
          <button className="cc-btn" onClick={() => send(t.change)} lang={scriptLang(t.change)}>{t.change}</button>
        </div>
      )}

      {suggestions.length > 0 && !closed && (
        <div className="cc-demo" aria-label="Demo shortcuts">
          <span><Icon name="Clapperboard" size={11} /> Demo: tap to reply as the customer</span>
          <div>
            {suggestions.map((s) => <button key={s} onClick={() => send(s)} lang={scriptLang(s)}>{s}</button>)}
          </div>
        </div>
      )}

      {closed ? (
        <div className="cc-closed"><Icon name="BellOff" size={15} /> {chat.optedOut ? t.optedOut : t.over}</div>
      ) : (
        <form className="cc-input" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t.placeholder} maxLength={500} aria-label={t.placeholder} disabled={!chat} lang={scriptLang(draft) || undefined} />
          <button type="submit" className="cc-send" disabled={!draft.trim() || sending || !chat} aria-label={t.send}>
            {sending ? <Spinner /> : <Icon name="SendHorizontal" size={18} />}
          </button>
        </form>
      )}
    </div>
  );
}





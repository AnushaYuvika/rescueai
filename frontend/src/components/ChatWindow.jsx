import { useCallback, useEffect, useRef, useState } from 'react';
import { chatApi, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { fmtClock } from '../lib/format';
import { Icon, Spinner } from './ui';

const CHIPS = {
  English: ['Yes, correct', 'No, change it'],
  Hinglish: ['Haan sahi hai', 'Nahi, badlo'],
  Hindi: ['हाँ, सही है', 'नहीं, बदलें'],
  Tamil: ['ஆம், சரி', 'இல்லை, மாற்று'],
};
const PLACEHOLDER = { English: 'Type a message', Hinglish: 'Message likhein', Hindi: 'संदेश लिखें', Tamil: 'செய்தியை எழுதுங்கள்' };

const asksConfirmation = (t = '') => /\bYES\b|हाँ लिखें|ஆம் என்று/.test(t);

function Linkify({ text }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) =>
    /^https?:\/\//.test(p) ? (
      <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a>
    ) : (
      <span key={i}>{p}</span>
    ),
  );
}

/**
 * The customer's side: a WhatsApp-style chat. `suggestions` are optional demo shortcuts shown above
 * the input so a presenter can play the customer with one tap.
 */
export default function ChatWindow({ id, token, compact = false, suggestions = [], onActivity }) {
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState([]); // optimistic customer messages
  const [err, setErr] = useState('');
  const bodyRef = useRef(null);
  const stickRef = useRef(true);

  const { data, error, reload } = usePoll(() => chatApi.get(id, token), 2500, [id, token]);
  const messages = data?.messages || [];
  const chat = data?.chat;
  const lang = chat?.language || 'English';

  const all = [...messages, ...pending.filter((p) => !messages.some((m) => m.sender === 'CUSTOMER' && m.text === p.text && Math.abs(new Date(m.at) - new Date(p.at)) < 20000))];
  const last = [...messages].reverse().find((m) => m.sender !== 'CUSTOMER');
  const closed = chat && ['OPTED_OUT', 'CLOSED'].includes(chat.status);
  const showChips = chat?.status === 'ACTIVE' && last?.sender === 'AGENT' && asksConfirmation(last.text) && !sending;

  useEffect(() => {
    const el = bodyRef.current;
    if (el && stickRef.current) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [all.length, sending]);

  const onScroll = () => {
    const el = bodyRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const send = useCallback(
    async (text) => {
      const t = String(text ?? '').trim();
      if (!t || sending) return;
      setErr('');
      setDraft('');
      setSending(true);
      stickRef.current = true;
      const optimistic = { id: `tmp-${Date.now()}`, sender: 'CUSTOMER', text: t, at: new Date().toISOString(), tmp: true };
      setPending((p) => [...p, optimistic]);
      try {
        await chatApi.send(id, token, t);
        await new Promise((r) => setTimeout(r, 350)); // let the typing dots register
        await reload();
        onActivity?.();
      } catch (e) {
        setErr(errMessage(e, 'Message not sent. Try again.'));
      } finally {
        setPending((p) => p.filter((x) => x.id !== optimistic.id));
        setSending(false);
      }
    },
    [id, token, sending, reload, onActivity],
  );

  if (error?.response?.status === 404) {
    return (
      <div className={`wa ${compact ? 'compact' : ''}`}>
        <div className="wa-notfound">
          <Icon name="LinkOff" size={28} />
          <h3>This chat link is not valid</h3>
          <p>Please use the link we sent you.</p>
        </div>
      </div>
    );
  }

  let lastDay = '';
  return (
    <div className={`wa ${compact ? 'compact' : ''}`}>
      <header className="wa-head">
        <div className="wa-avatar">{(chat?.brand || 'D').slice(0, 1)}</div>
        <div className="wa-title">
          <strong>Dellivery{chat?.brand ? ` · ${chat.brand}` : ''}</strong>
          <span>{sending ? 'typing…' : chat?.humanTakeover ? 'Support team is here' : closed ? 'chat ended' : 'online'}</span>
        </div>
        <Icon name="ShieldCheck" size={18} title="Verified business" />
      </header>

      <div className="wa-body" ref={bodyRef} onScroll={onScroll}>
        {!data && !error && (
          <div className="wa-loading"><Spinner size={22} /></div>
        )}
        {chat && (
          <div className="wa-note"><Icon name="Lock" size={12} /> Delivery update for {chat.awb}. We will never ask for card details or promise refunds or discounts.</div>
        )}
        {all.map((m) => {
          const day = new Date(m.at).toDateString();
          const sep = day !== lastDay;
          lastDay = day;
          if (m.sender === 'SYSTEM') {
            return (
              <div key={m.id}>
                {sep && <div className="wa-day">{day === new Date().toDateString() ? 'Today' : day}</div>}
                <div className="wa-system pop-in">{m.text}</div>
              </div>
            );
          }
          const mine = m.sender === 'CUSTOMER';
          return (
            <div key={m.id}>
              {sep && <div className="wa-day">{day === new Date().toDateString() ? 'Today' : day}</div>}
              <div className={`wa-row ${mine ? 'mine' : 'theirs'}`}>
                <div className={`wa-bubble pop-in ${mine ? 'mine' : 'theirs'} ${m.kind === 'REMINDER' ? 'reminder' : ''}`}>
                  {m.sender === 'HUMAN' && <span className="wa-author">Dellivery support</span>}
                  {m.kind === 'REMINDER' && <span className="wa-author"><Icon name="BellRing" size={11} /> Reminder</span>}
                  {m.channel === 'voice' && <span className="wa-author voice"><Icon name="PhoneCall" size={11} /> On call</span>}
                  <span className="wa-text"><Linkify text={m.text} /></span>
                  <span className="wa-meta">
                    {fmtClock(m.at)}
                    {mine && <Icon name={m.tmp ? 'Check' : 'CheckCheck'} size={14} className={m.tmp ? '' : 'seen'} />}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
        {sending && (
          <div className="wa-row theirs">
            <div className="wa-bubble theirs typing" aria-label="Assistant is typing"><i /><i /><i /></div>
          </div>
        )}
      </div>

      {err && <div className="wa-err" role="alert">{err}</div>}

      {(showChips || suggestions.length > 0) && !closed && (
        <div className="wa-chips">
          {showChips && (CHIPS[lang] || CHIPS.English).map((c) => (
            <button key={c} className="wa-chip primary" onClick={() => send(c)}>{c}</button>
          ))}
          {suggestions.map((s) => (
            <button key={s} className="wa-chip" onClick={() => send(s)} title="Demo shortcut">{s}</button>
          ))}
        </div>
      )}

      {closed ? (
        <div className="wa-closed">
          <Icon name="BellOff" size={14} /> {chat.optedOut ? 'You opted out. No more messages will be sent.' : 'This conversation has ended.'}
        </div>
      ) : (
        <form className="wa-input" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={PLACEHOLDER[lang] || PLACEHOLDER.English}
            maxLength={500}
            aria-label="Message"
            disabled={!chat}
          />
          <button type="submit" className="wa-send" disabled={!draft.trim() || sending || !chat} aria-label="Send">
            {sending ? <Spinner /> : <Icon name="SendHorizontal" size={18} />}
          </button>
        </form>
      )}
    </div>
  );
}


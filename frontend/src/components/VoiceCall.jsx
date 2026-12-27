import { useCallback, useEffect, useRef, useState } from 'react';
import { ops, errMessage } from '../lib/api';
import { Icon, Spinner } from './ui';

const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;
const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

/** Speak text with the browser's voice for `locale`. Resolves when finished (or after a timeout). */
function speak(text, locale, muted) {
  return new Promise((resolve) => {
    if (!hasTts || muted || !text) return resolve(false);
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = locale;
    const voices = window.speechSynthesis.getVoices();
    const v = voices.find((x) => x.lang === locale) || voices.find((x) => x.lang?.startsWith(locale.split('-')[0]));
    if (v) u.voice = v;
    const done = () => resolve(Boolean(v));
    u.onend = done;
    u.onerror = done;
    setTimeout(done, Math.min(25000, 2500 + text.length * 90));
    window.speechSynthesis.speak(u);
  });
}

const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/**
 * Simulated outbound call. The audio runs in the browser (speech synthesis and recognition), the
 * conversation runs through the same engine as the chat, so it shows up in the inbox and timeline.
 */
export default function VoiceCall({ conversationId, customerName, suggestions = [], onClose }) {
  const [phase, setPhase] = useState('ringing'); // ringing | connected | ended
  const [lines, setLines] = useState([]);
  const [seconds, setSeconds] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [locale, setLocale] = useState('en-IN');
  const [endedNote, setEndedNote] = useState('');
  const recRef = useRef(null);
  const secRef = useRef(0);
  const startedRef = useRef(false);
  const endRef = useRef(false);
  const listRef = useRef(null);

  const say = useCallback(async (text, loc, isMuted) => {
    setSpeaking(true);
    const hadVoice = await speak(text, loc, isMuted);
    setSpeaking(false);
    if (!hadVoice && hasTts && !isMuted) setNote('No voice installed for this language on your device. Captions only.');
  }, []);

  // ring, then connect
  useEffect(() => {
    // The guard lives inside the timer: StrictMode mounts effects twice in dev, and only the
    // surviving timer may start the call on the server.
    const t = setTimeout(async () => {
      if (startedRef.current) return;
      startedRef.current = true;
      try {
        const r = await ops.voiceStart(conversationId);
        setLocale(r.locale);
        setPhase('connected');
        setLines([{ who: 'agent', text: r.greeting }]);
        say(r.greeting, r.locale, false);
      } catch (e) {
        setEndedNote(errMessage(e));
        setPhase('ended');
      }
    }, 2600);
    return () => clearTimeout(t);
  }, [conversationId, say]);

  // call timer
  useEffect(() => {
    if (phase !== 'connected') return undefined;
    const t = setInterval(() => { secRef.current += 1; setSeconds(secRef.current); }, 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [lines.length]);

  const finish = useCallback(async (result = 'completed') => {
    if (endRef.current) return;
    endRef.current = true;
    window.speechSynthesis?.cancel();
    recRef.current?.stop?.();
    setPhase('ended');
    try {
      const r = await ops.voiceEnd(conversationId, { result, seconds: secRef.current });
      setEndedNote(result === 'no-answer' ? (r.escalated ? 'Nobody answered. The conversation has gone to the ops team.' : 'Nobody answered.') : 'Call ended.');
    } catch (e) {
      setEndedNote(errMessage(e));
    }
  }, [conversationId]);

  useEffect(() => () => { window.speechSynthesis?.cancel(); recRef.current?.stop?.(); }, []);

  const turn = useCallback(async (speech) => {
    const text = String(speech || '').trim();
    if (!text || busy || phase !== 'connected') return;
    setDraft('');
    setBusy(true);
    setLines((l) => [...l, { who: 'customer', text }]);
    try {
      const r = await ops.voiceTurn(conversationId, text);
      if (r.reply) setLines((l) => [...l, { who: 'agent', text: r.reply }]);
      await say(r.reply, r.locale, muted);
      if (r.status && r.status !== 'ACTIVE') {
        setLines((l) => [...l, { who: 'agent', text: r.goodbye }]);
        await say(r.goodbye, r.locale, muted);
        setTimeout(() => finish('completed'), 600);
      }
    } catch (e) {
      setLines((l) => [...l, { who: 'system', text: errMessage(e) }]);
    } finally {
      setBusy(false);
    }
  }, [busy, phase, conversationId, say, muted, finish]);

  const listen = () => {
    if (!SR) return;
    if (listening) { recRef.current?.stop(); return; }
    window.speechSynthesis?.cancel();
    const rec = new SR();
    rec.lang = locale;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => turn(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    rec.onerror = () => { setListening(false); setNote('Could not hear that. Type it below or tap a suggestion.'); };
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="modal-back fade-in" role="dialog" aria-modal="true" aria-label="Simulated voice call">
      <div className="call pop-in">
        <div className={`call-head ${phase}`}>
          <div className="call-avatar">
            {phase === 'ringing' && <><i /><i /><i /></>}
            <span>{(customerName || 'C').slice(0, 1)}</span>
          </div>
          <h3>{customerName || 'Customer'}</h3>
          <p className="muted small">
            {phase === 'ringing' && 'Calling…'}
            {phase === 'connected' && <>On call · {fmt(seconds)}</>}
            {phase === 'ended' && (endedNote || 'Call ended')}
          </p>
          <span className="call-tag"><Icon name="Info" size={11} /> Simulated call · audio runs in your browser, no Twilio needed</span>
          {phase === 'connected' && (
            <div className={`wave ${speaking ? 'on' : ''}`} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 70}ms` }} />)}</div>
          )}
        </div>

        {phase !== 'ringing' && (
          <div className="call-lines" ref={listRef}>
            {lines.map((l, i) => (
              <div key={i} className={`call-line ${l.who} pop-in`}>
                <small>{l.who === 'agent' ? 'Assistant' : l.who === 'customer' ? 'Customer' : 'System'}</small>
                {l.text}
              </div>
            ))}
            {busy && <div className="call-line agent"><span className="dots"><i /><i /><i /></span></div>}
          </div>
        )}

        {note && phase === 'connected' && <div className="call-note"><Icon name="Info" size={13} /> {note}</div>}

        {phase === 'connected' && (
          <>
            {suggestions.length > 0 && (
              <div className="call-chips">
                {suggestions.map((s) => <button key={s} onClick={() => turn(s)} disabled={busy}>{s}</button>)}
              </div>
            )}
            <form className="call-input" onSubmit={(e) => { e.preventDefault(); turn(draft); }}>
              {SR && (
                <button type="button" className={`mic ${listening ? 'on' : ''}`} onClick={listen} aria-label={listening ? 'Stop listening' : 'Speak'} title="Speak as the customer">
                  <Icon name={listening ? 'MicOff' : 'Mic'} size={18} />
                </button>
              )}
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={SR ? 'Speak, or type what the customer says' : 'Type what the customer says'} disabled={busy} maxLength={300} />
              <button className="btn primary sm" disabled={!draft.trim() || busy}>{busy ? <Spinner /> : 'Say'}</button>
            </form>
          </>
        )}

        <div className="call-actions">
          {phase === 'ringing' && (
            <button className="btn bad" onClick={() => finish('no-answer')}><Icon name="PhoneOff" size={16} /> Customer does not pick up</button>
          )}
          {phase === 'connected' && (
            <>
              <button className="btn ghost" onClick={() => { setMuted((m) => !m); window.speechSynthesis?.cancel(); }} aria-pressed={muted}>
                <Icon name={muted ? 'VolumeX' : 'Volume2'} size={16} /> {muted ? 'Voice off' : 'Voice on'}
              </button>
              <button className="btn bad" onClick={() => finish('completed')}><Icon name="PhoneOff" size={16} /> Hang up</button>
            </>
          )}
          {phase === 'ended' && <button className="btn primary" onClick={onClose}>Close</button>}
        </div>
      </div>
    </div>
  );
}

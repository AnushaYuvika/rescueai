import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ops, errMessage } from '../lib/api';
import { Icon, Spinner } from './ui';

const hasTts = typeof window !== 'undefined' && 'speechSynthesis' in window;
const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const LANG_NAME = { 'en-IN': 'English', 'hi-IN': 'Hindi', 'ta-IN': 'Tamil' };

// Browsers load their voice list asynchronously; the first call often returns an empty list.
function loadVoices() {
  return new Promise((resolve) => {
    if (!hasTts) return resolve([]);
    const now = window.speechSynthesis.getVoices();
    if (now.length) return resolve(now);
    const done = () => { window.speechSynthesis.removeEventListener('voiceschanged', done); resolve(window.speechSynthesis.getVoices()); };
    window.speechSynthesis.addEventListener('voiceschanged', done);
    setTimeout(done, 1500);
    return undefined;
  });
}

function findVoice(voices, locale) {
  const base = locale.split('-')[0];
  return voices.find((v) => v.lang?.replace('_', '-') === locale) || voices.find((v) => v.lang?.toLowerCase().startsWith(base));
}

/** Speaks with a real matching voice. Never reads Devanagari or Tamil with an English voice. */
async function speakText(text, locale) {
  if (!hasTts || !text) return { spoken: false };
  const voice = findVoice(await loadVoices(), locale);
  if (!voice) return { spoken: false, missing: true };
  window.speechSynthesis.cancel();
  await new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.95;
    const finish = () => resolve();
    u.onend = finish;
    u.onerror = finish;
    window.speechSynthesis.speak(u);
    setTimeout(finish, Math.min(30000, 3000 + text.length * 110)); // some engines never fire onend
  });
  return { spoken: true, voice: voice.name };
}

const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

const RECOG_ERRORS = {
  'not-allowed': 'Microphone is blocked. Click the lock icon in the address bar, allow the microphone, then tap the mic.',
  'service-not-allowed': 'Microphone is blocked. Click the lock icon in the address bar, allow the microphone, then tap the mic.',
  'audio-capture': 'No microphone was found on this device.',
  network: "The browser's speech service could not be reached. Type or tap a reply instead.",
  'language-not-supported': 'This browser cannot recognise that language. Type or tap a reply instead.',
};

/**
 * Simulated outbound call. The audio runs in the browser, the conversation runs through the same
 * engine as the chat, so it shows up in the inbox and timeline.
 *
 * The call is hands-free like a real one: the assistant speaks, then the mic opens by itself. A live
 * level meter shows the microphone is picking you up, and what was recognised appears as you speak.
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
  const [heard, setHeard] = useState('');
  const [level, setLevel] = useState(0);
  const [micState, setMicState] = useState('pending'); // pending | ok | blocked | none | unsupported
  const [micMsg, setMicMsg] = useState('');
  const [voiceInfo, setVoiceInfo] = useState('');
  const [endedNote, setEndedNote] = useState('');
  const [locale, setLocale] = useState('en-IN');

  const phaseRef = useRef('ringing');
  const busyRef = useRef(false);
  const speakingRef = useRef(false);
  const mutedRef = useRef(false);
  const autoRef = useRef(true);
  const localeRef = useRef('en-IN');
  const recRef = useRef(null);
  const silenceRef = useRef(0);
  const secRef = useRef(0);
  const startedRef = useRef(false);
  const endRef = useRef(false);
  const listRef = useRef(null);
  const turnRef = useRef(() => {});
  const listenRef = useRef(() => {});
  const mediaRef = useRef({ stream: null, ctx: null, timer: null });

  const setPhaseBoth = (p) => { phaseRef.current = p; setPhase(p); };

  const say = useCallback(async (text, loc) => {
    if (!text) return;
    speakingRef.current = true;
    setSpeaking(true);
    const r = mutedRef.current ? { spoken: false, muted: true } : await speakText(text, loc);
    speakingRef.current = false;
    setSpeaking(false);
    if (r.missing) setVoiceInfo(`No ${LANG_NAME[loc] || 'matching'} voice is installed on this device, so replies show as captions only.`);
    else if (r.spoken) setVoiceInfo(`Voice: ${r.voice}`);
  }, []);

  // --- microphone level meter: proves the browser is hearing you -------------------------------
  const startMeter = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) { setMicState('unsupported'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const timer = setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) { const v = (data[i] - 128) / 128; sum += v * v; }
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 7));
      }, 70);
      mediaRef.current = { stream, ctx, timer };
      setMicState('ok');
    } catch (e) {
      setMicState(e?.name === 'NotFoundError' ? 'none' : 'blocked');
      autoRef.current = false;
    }
  }, []);

  const stopMedia = useCallback(() => {
    const m = mediaRef.current;
    clearInterval(m.timer);
    m.stream?.getTracks().forEach((t) => t.stop());
    m.ctx?.close?.().catch(() => {});
    mediaRef.current = { stream: null, ctx: null, timer: null };
    setLevel(0);
  }, []);

  const stopListening = useCallback(() => {
    const r = recRef.current;
    recRef.current = null;
    try { r?.abort(); } catch { /* already stopped */ }
    setListening(false);
  }, []);

  // --- recognition: opens automatically after the assistant finishes speaking -------------------
  const listen = useCallback(() => {
    if (!SR || phaseRef.current !== 'connected' || busyRef.current || speakingRef.current || recRef.current) return;
    const rec = new SR();
    rec.lang = localeRef.current;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let gotFinal = false;
    let error = null;
    rec.onstart = () => { setListening(true); setHeard(''); setMicMsg(''); };
    rec.onresult = (e) => {
      let interim = '';
      let final = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript; else interim += r[0].transcript;
      }
      setHeard(final || interim);
      if (final.trim()) { gotFinal = true; silenceRef.current = 0; turnRef.current(final); }
    };
    rec.onerror = (e) => {
      error = e.error;
      if (e.error === 'aborted') return;
      if (RECOG_ERRORS[e.error]) { setMicMsg(RECOG_ERRORS[e.error]); autoRef.current = false; if (e.error.includes('allowed')) setMicState('blocked'); }
    };
    rec.onend = () => {
      if (recRef.current === rec) recRef.current = null;
      setListening(false);
      const retry = !gotFinal && autoRef.current && phaseRef.current === 'connected' && !busyRef.current && !speakingRef.current && (!error || error === 'no-speech');
      if (!retry) return;
      silenceRef.current += 1;
      if (silenceRef.current <= 3) setTimeout(() => listenRef.current(), 300);
      else setMicMsg("I'm not hearing anything. Check the meter above moves when you talk, then tap the mic. You can also type or tap a reply.");
    };
    recRef.current = rec;
    try { rec.start(); } catch { recRef.current = null; }
  }, []);

  const finish = useCallback(async (result = 'completed') => {
    if (endRef.current) return;
    endRef.current = true;
    window.speechSynthesis?.cancel();
    stopListening();
    stopMedia();
    setPhaseBoth('ended');
    try {
      const r = await ops.voiceEnd(conversationId, { result, seconds: secRef.current });
      setEndedNote(result === 'no-answer' ? (r.escalated ? 'Nobody answered. The conversation has gone to the ops team.' : 'Nobody answered.') : 'Call ended.');
    } catch (e) {
      setEndedNote(errMessage(e));
    }
  }, [conversationId, stopListening, stopMedia]);

  const turn = useCallback(async (speech) => {
    const text = String(speech || '').trim();
    if (!text || busyRef.current || phaseRef.current !== 'connected') return;
    stopListening();
    busyRef.current = true;
    setBusy(true);
    setDraft('');
    setHeard('');
    setMicMsg('');
    setLines((l) => [...l, { who: 'customer', text }]);
    let ended = false;
    try {
      const r = await ops.voiceTurn(conversationId, text);
      if (r.reply) setLines((l) => [...l, { who: 'agent', text: r.reply }]);
      await say(r.reply, r.locale);
      if (r.status && r.status !== 'ACTIVE') {
        ended = true;
        setLines((l) => [...l, { who: 'agent', text: r.goodbye }]);
        await say(r.goodbye, r.locale);
        setTimeout(() => finish('completed'), 500);
      }
    } catch (e) {
      setLines((l) => [...l, { who: 'system', text: errMessage(e) }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (!ended) setTimeout(() => listenRef.current(), 250);
    }
  }, [conversationId, say, finish, stopListening]);

  useEffect(() => { turnRef.current = turn; listenRef.current = listen; }, [turn, listen]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);

  // ring, then connect. The guard is inside the timer so StrictMode's double mount cannot skip it.
  useEffect(() => {
    // Prime speech output inside the user's click so browsers allow the greeting later.
    if (hasTts) { try { window.speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch { /* ignore */ } }
    const t = setTimeout(async () => {
      if (startedRef.current) return;
      startedRef.current = true;
      try {
        const r = await ops.voiceStart(conversationId);
        localeRef.current = r.locale;
        setLocale(r.locale);
        setPhaseBoth('connected');
        setLines([{ who: 'agent', text: r.greeting }]);
        if (!SR) { setMicState('unsupported'); setMicMsg("Voice input needs Chrome or Edge. You can still type or tap a reply below."); autoRef.current = false; }
        await startMeter();
        await say(r.greeting, r.locale);
        listenRef.current();
      } catch (e) {
        setEndedNote(errMessage(e));
        setPhaseBoth('ended');
      }
    }, 2600);
    return () => clearTimeout(t);
  }, [conversationId, say, startMeter]);

  useEffect(() => {
    if (phase !== 'connected') return undefined;
    const t = setInterval(() => { secRef.current += 1; setSeconds(secRef.current); }, 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [lines.length, heard]);

  useEffect(() => () => { window.speechSynthesis?.cancel(); try { recRef.current?.abort(); } catch { /* ignore */ } stopMedia(); }, [stopMedia]);

  const toggleMic = () => {
    if (listening) { autoRef.current = false; stopListening(); return; }
    autoRef.current = true;
    silenceRef.current = 0;
    setMicMsg('');
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    listen();
  };

  const status = busy ? 'Thinking…' : speaking ? 'Assistant is speaking…' : listening ? 'Listening… speak now' : micState === 'blocked' || micState === 'none' ? 'Microphone unavailable' : SR ? 'Tap the mic to talk' : 'Type or tap a reply';

  // Portal to <body>: an animated ancestor would otherwise trap this fixed overlay inside its box.
  return createPortal(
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

        {phase === 'connected' && (
          <div className={`mic-strip ${listening ? 'live' : ''} ${micState === 'blocked' || micState === 'none' ? 'bad' : ''}`}>
            <button type="button" className={`mic ${listening ? 'on' : ''}`} onClick={toggleMic} disabled={!SR || busy} aria-label={listening ? 'Stop listening' : 'Start talking'} title={SR ? 'Talk as the customer' : 'Voice input needs Chrome or Edge'}>
              <Icon name={listening ? 'MicOff' : 'Mic'} size={18} />
            </button>
            <div className="mic-body">
              <div className="mic-status">{status}</div>
              <div className="meter" aria-label="Microphone level" role="img"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
            </div>
            <span className={`mic-dot ${micState}`} title={micState === 'ok' ? 'Microphone connected' : 'Microphone not connected'} />
          </div>
        )}

        {phase !== 'ringing' && (
          <div className="call-lines" ref={listRef}>
            {lines.map((l, i) => (
              <div key={i} className={`call-line ${l.who} pop-in`}>
                <small>{l.who === 'agent' ? 'Assistant' : l.who === 'customer' ? 'Customer' : 'System'}</small>
                {l.text}
              </div>
            ))}
            {heard && <div className="call-line customer live"><small>You are saying…</small>{heard}</div>}
            {busy && <div className="call-line agent"><span className="dots"><i /><i /><i /></span></div>}
          </div>
        )}

        {phase === 'connected' && (micMsg || voiceInfo || micState === 'blocked') && (
          <div className="call-note">
            {micState === 'blocked' && !micMsg && <div><Icon name="TriangleAlert" size={13} /> Microphone is blocked. Allow it in the address bar to talk, or type and tap replies.</div>}
            {micMsg && <div><Icon name="TriangleAlert" size={13} /> {micMsg}</div>}
            {voiceInfo && <div><Icon name="Volume2" size={13} /> {voiceInfo}</div>}
          </div>
        )}

        {phase === 'connected' && (
          <>
            {suggestions.length > 0 && (
              <div className="call-chips">
                {suggestions.map((s) => <button key={s} onClick={() => turn(s)} disabled={busy}>{s}</button>)}
              </div>
            )}
            <form className="call-input" onSubmit={(e) => { e.preventDefault(); turn(draft); }}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`Or type what the customer says (${LANG_NAME[locale] || 'English'})`} disabled={busy} maxLength={300} />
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
    </div>,
    document.body,
  );
}


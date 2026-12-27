import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import samples from '../landing/samples.json';
import { Icon } from '../components/ui';
import Logo, { Mark } from '../components/Logo';
import { usePageTitle } from '../hooks/usePageTitle';
import { scriptLang } from '../lib/format';

const REDUCED = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Fades sections in as they scroll into view. Honors reduced motion. */
function useReveal() {
  const ref = useRef(null);
  const [shown, setShown] = useState(REDUCED);
  useEffect(() => {
    const el = ref.current;
    if (!el || shown || !('IntersectionObserver' in window)) { if (!shown) setTimeout(() => setShown(true), 0); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);
  return [ref, shown];
}

function Reveal({ as: Tag = 'div', className = '', children, ...rest }) {
  const [ref, shown] = useReveal();
  return <Tag ref={ref} className={`reveal ${shown ? 'in' : ''} ${className}`} {...rest}>{children}</Tag>;
}

const REASONS = [
  { icon: 'PhoneOff', title: 'Customer unavailable', does: 'Asks for a new day and time, reads it back, then requests the reattempt.' },
  { icon: 'MapPin', title: 'Incorrect address', does: 'Collects house number, landmark and pincode. Checks the pincode before anything is sent.' },
  { icon: 'Wallet', title: 'Cash not ready', does: 'Offers online payment and sends a payment link. Never a discount.' },
  { icon: 'CalendarClock', title: 'Wants another day', does: 'Offers valid days. Sundays and dates beyond three days are declined politely.' },
  { icon: 'Ban', title: 'Refuses the order', does: 'Confirms once, then requests the return. No arguing.' },
];

const STEPS = [
  { icon: 'PackageX', title: 'Failed delivery detected', text: 'RescueAI reads new failures from the transport system.' },
  { icon: 'MessageCircle', title: 'Customer contacted', text: 'A chat message in their language, specific to what went wrong.' },
  { icon: 'Sparkles', title: 'Issue understood', text: 'A new day, a corrected address, online payment or a return.' },
  { icon: 'CircleCheck', title: 'Customer confirms', text: 'The outcome is read back. Nothing is sent until they say yes.' },
  { icon: 'DatabaseZap', title: 'Transport system updated', text: 'One update with one key, so a retry never double-books a courier.' },
  { icon: 'ChartBar', title: 'Resolution tracked', text: 'Outcome, timeline and cost appear in the ops console.' },
];

const FEATURES = [
  { icon: 'Languages', title: 'Multilingual conversations', text: 'English, Hindi, Hinglish and Tamil. Replies come in the customer\u2019s own script.' },
  { icon: 'CalendarCheck', title: 'Delivery rescheduling', text: 'From today to three days ahead, never on a Sunday, in a morning, afternoon or evening slot.' },
  { icon: 'MapPinCheck', title: 'Address correction', text: 'House number, landmark and a pincode that is validated and checked for service before it is sent.' },
  { icon: 'Wallet', title: 'COD to prepaid conversion', text: 'Sends a payment link. A payment shows as requested until it is received.' },
  { icon: 'UserRoundCog', title: 'Human intervention', text: 'Take over any chat, reply as the team, and hand it back. STOP is always honoured.' },
  { icon: 'ChartBar', title: 'Operational analytics', text: 'Reply rate, recovery rate, time to resolve and cost per recovered shipment.' },
  { icon: 'ShieldCheck', title: 'Confirmation-based updates', text: 'Nothing changes in the transport system until the customer confirms, and each update is safe to retry.' },
];

const LANGS = ['English', 'Hinglish', 'Hindi', 'Tamil'];
const LANG_LABEL = { English: 'English', Hinglish: 'Hinglish', Hindi: 'हिन्दी', Tamil: 'தமிழ்' };

/** Plays one sample conversation. Remounted (via key) whenever the scenario, language or replay changes. */
function DemoStage({ scenario, lang, onReplay }) {
  const sample = scenario.languages[lang];
  const msgs = sample.messages;
  const total = msgs.length;
  const confirmIdx = total - 2; // the customer's final "yes"
  const [shown, setShown] = useState(REDUCED ? total : 0);
  const [typing, setTyping] = useState(false);
  const bodyRef = useRef(null);

  // One message at a time. With reduced motion the whole conversation is shown at once.
  useEffect(() => {
    if (REDUCED) return undefined;
    let i = 0;
    let timer;
    const next = () => {
      if (i >= total) return;
      const m = msgs[i];
      const delay = i === 0 ? 500 : m.from === 'agent' ? 1100 : 900;
      if (m.from === 'agent' && i > 0) setTyping(true);
      timer = setTimeout(() => { setTyping(false); i += 1; setShown(i); next(); }, delay);
    };
    next();
    return () => clearTimeout(timer);
  }, [msgs, total]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: REDUCED ? 'auto' : 'smooth' });
  }, [shown, typing]);

  const confirmed = shown > confirmIdx;
  const steps = [
    { label: 'Request understood', done: shown >= 2 },
    { label: 'Read back to the customer', done: shown >= confirmIdx },
    { label: 'Customer confirmed', done: confirmed },
    { label: 'Transport system updated', done: confirmed },
  ];

  return (
    <div className="demo-stage">
      <div className="demo-phone">
        <div className="sample-tag"><Icon name="Info" size={12} /> Sample conversation. Not live data.</div>
        <div className="phone" aria-label="Sample customer chat">
          <div className="phone-notch" aria-hidden="true" />
          <div className="cc compact">
            <header className="cc-head">
              <span className="cc-mark"><Mark size={34} /></span>
              <div className="cc-title"><strong>RescueAI <span>for Dellivery</span></strong><span className="cc-status"><i className={`cc-dot ${typing ? 'typing' : ''}`} />{typing ? 'Typing…' : 'Online'}</span></div>
            </header>
            <div className="cc-body" ref={bodyRef} role="log" aria-label="Sample conversation" tabIndex={0}>
              {msgs.slice(0, shown).map((m, i) => (
                <div key={i} className={`cc-row ${m.from === 'customer' ? 'mine' : 'theirs'}`}>
                  <div className={`cc-bubble pop-in ${m.from === 'customer' ? 'mine' : 'theirs'}`}>
                    <span className="cc-text" lang={scriptLang(m.text)}>{m.text}</span>
                  </div>
                </div>
              ))}
              {typing && <div className="cc-row theirs"><div className="cc-bubble theirs typing" aria-hidden="true"><i /><i /><i /></div></div>}
            </div>
            <div className="demo-phone-foot">
              <button className="btn sm" onClick={onReplay}><Icon name="RotateCcw" size={13} /> Replay</button>
              <button className="btn ghost sm" onClick={() => { setShown(total); setTyping(false); }} disabled={shown >= total}>Skip to end</button>
            </div>
          </div>
        </div>
      </div>

      <aside className="demo-side" aria-label="What happens behind the scenes">
        <div className="sample-tag"><Icon name="Info" size={12} /> Example of the update. Not live data.</div>
        <h3>What happens behind the scenes</h3>
        <ol className="demo-steps">
          {steps.map((s) => <li key={s.label} className={s.done ? 'done' : ''}><span aria-hidden="true">{s.done ? <Icon name="Check" size={12} /> : null}</span>{s.label}</li>)}
        </ol>
        <div className={`tms-card ${confirmed ? 'on' : ''}`} aria-live="polite">
          <div className="tms-head"><span className="mono">{sample.tms.endpoint}</span></div>
          {confirmed ? (
            <>
              <pre className="tms-body">{JSON.stringify(sample.tms.body, null, 2)}</pre>
              <div className="tms-result"><span className="badge tone-good">{sample.tms.outcome}</span><small>{sample.tms.kind === 'prepaid' ? 'Payment is requested, not yet received.' : sample.tms.kind === 'rto' ? 'The order goes back after the courier collects it.' : 'The carrier confirms delivery on the day.'}</small></div>
            </>
          ) : (
            <p className="tms-wait">Waiting for the customer to confirm. Nothing is sent yet.</p>
          )}
        </div>
        <Link className="btn primary block" to={`/app/studio?demo=1&scenario=${scenario.id}&lang=${lang}`}>Run this scenario live <Icon name="ArrowUpRight" size={15} /></Link>
        <p className="hint small">Opens the Demo Studio with a real failed delivery in the sandbox.</p>
      </aside>
    </div>
  );
}

function DemoPlayer() {
  const [scenarioId, setScenarioId] = useState(samples.scenarios[0].id);
  const [lang, setLang] = useState('English');
  const [run, setRun] = useState(0);
  const scenario = samples.scenarios.find((s) => s.id === scenarioId);
  return (
    <div className="demo">
      <div className="demo-controls">
        <div className="demo-tabs" role="tablist" aria-label="Delivery problem">
          {samples.scenarios.map((s) => (
            <button key={s.id} role="tab" aria-selected={s.id === scenarioId} onClick={() => setScenarioId(s.id)}>{s.title}</button>
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label="Customer language">
          {LANGS.map((l) => (
            <button key={l} role="radio" aria-checked={l === lang} className={l === lang ? 'on' : ''} onClick={() => setLang(l)} lang={l === 'Hindi' ? 'hi' : l === 'Tamil' ? 'ta' : undefined}>{LANG_LABEL[l]}</button>
          ))}
        </div>
      </div>
      <p className="demo-blurb">{scenario.blurb}</p>
      <DemoStage key={`${scenarioId}-${lang}-${run}`} scenario={scenario} lang={lang} onReplay={() => setRun((r) => r + 1)} />
    </div>
  );
}
export default function Landing() {
  usePageTitle('');
  const [menu, setMenu] = useState(false);
  return (
    <div className="site">
      <header className="site-head">
        <div className="wrap site-head-in">
          <Logo to="/" />
          <nav className={`site-nav ${menu ? 'open' : ''}`} aria-label="Site">
            <a href="#how" onClick={() => setMenu(false)}>How it works</a>
            <a href="#features" onClick={() => setMenu(false)}>Features</a>
            <a href="#demo" onClick={() => setMenu(false)}>Interactive demo</a>
          </nav>
          <div className="site-cta">
            <Link className="btn primary" to="/app">Open console <Icon name="ArrowUpRight" size={15} /></Link>
            <button className="icon-btn site-menu" onClick={() => setMenu((m) => !m)} aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu}><Icon name={menu ? 'X' : 'Menu'} size={20} /></button>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <section className="hero wrap">
          <div className="hero-copy">
            <span className="label">Delivery recovery</span>
            <h1>Give missed deliveries a <em className="accent">second chance.</em></h1>
            <p className="lede">RescueAI chats with customers right after a failed delivery. They pick a new time, fix an address or switch to prepaid before the parcel heads back, and your transport system updates once they confirm.</p>
            <div className="hero-actions">
              <Link className="btn primary big" to="/app/studio?demo=1">Try the live demo <Icon name="ArrowUpRight" size={16} /></Link>
              <a className="btn big" href="#demo">See a sample chat <Icon name="ArrowDown" size={16} /></a>
            </div>
            <ul className="hero-facts">
              <li><Icon name="Languages" size={15} /> English, Hindi, Hinglish and Tamil</li>
              <li><Icon name="CircleCheck" size={15} /> Updates only after the customer confirms</li>
              <li><Icon name="UserRoundCog" size={15} /> Your team can step in at any time</li>
            </ul>
          </div>
          <div className="hero-art">
            <img src="/rescue/parcel.webp" width="1200" height="1200" alt="An orange arrow looping around a parcel" fetchPriority="high" />
          </div>
        </section>

        <section className="band" id="problem">
          <Reveal className="wrap split">
            <div>
              <span className="label">The problem</span>
              <h2>Most failed deliveries can still be saved.</h2>
              <p className="lede">A missed delivery is rarely a lost customer. They were out, the address was unclear, or they had no cash. Today the next call often comes after the courier has already marked the parcel for return.</p>
              <dl className="facts">
                <div><dt>About 18%</dt><dd>of cash-on-delivery shipments fail on the first attempt.</dd></div>
                <div><dt>₹150 to ₹200</dt><dd>in two-way freight for every return to origin.</dd></div>
                <div><dt>About 35%</dt><dd>of customers reached by a manual call desk, usually late.</dd></div>
              </dl>
              <p className="source">Figures from Dellivery's pilot brief.</p>
            </div>
            <ul className="reasons">
              {REASONS.map((r) => (
                <li key={r.title}>
                  <span className="reason-icon"><Icon name={r.icon} size={17} /></span>
                  <div><h3>{r.title}</h3><p>{r.does}</p></div>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        <section className="wrap section" id="how">
          <Reveal>
            <span className="label">How it works</span>
            <h2>From failed delivery to confirmed fix.</h2>
            <ol className="flow">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="flow-n"><Icon name={s.icon} size={18} /></span>
                  <small className="mono">{String(i + 1).padStart(2, '0')}</small>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </Reveal>
        </section>

        <section className="band alt" id="demo">
          <div className="wrap">
            <Reveal>
              <span className="label">Interactive demo</span>
              <h2>One conversation. One confirmed fix.</h2>
              <p className="lede">Pick a delivery problem and a language to watch a sample conversation. These are real replies from the RescueAI engine, played back. They are examples, not live customer data.</p>
              <DemoPlayer />
            </Reveal>
          </div>
        </section>

        <section className="wrap section" id="features">
          <Reveal className="split features">
            <div className="features-intro">
              <span className="label">Product capabilities</span>
              <h2>Built for the people who run the desk.</h2>
              <p className="lede">Everything the desk does by phone today, in a chat that customers actually answer, with your team in control.</p>
              <Link className="btn" to="/app">Open the console <Icon name="ArrowUpRight" size={15} /></Link>
            </div>
            <ul className="feature-list">
              {FEATURES.map((f) => (
                <li key={f.title}>
                  <span className="reason-icon"><Icon name={f.icon} size={17} /></span>
                  <div><h3>{f.title}</h3><p>{f.text}</p></div>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        <section className="final" aria-labelledby="final-h">
          <Reveal className="wrap final-in">
            <div>
              <h2 id="final-h">Give the next missed delivery <em className="accent">a second chance.</em></h2>
              <p>Play the customer in the live demo, or open the console to see what the team sees.</p>
            </div>
            <div className="final-actions">
              <Link className="btn big light" to="/app/studio?demo=1">Try the live demo <Icon name="ArrowUpRight" size={16} /></Link>
              <Link className="btn big outline" to="/app">Open console</Link>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="site-foot">
        <div className="wrap foot-in">
          <div><Logo to="/" size="sm" /><p>Dellivery RescueAI. Failed delivery recovery in chat.</p></div>
          <nav aria-label="Footer">
            <a href="#how">How it works</a>
            <a href="#demo">Interactive demo</a>
            <a href="#features">Features</a>
            <Link to="/app/studio?demo=1">Live demo</Link>
            <Link to="/app">Console</Link>
          </nav>
        </div>
        <div className="wrap foot-note">Conversations on this page are samples generated by the product's own engine. Console and demo data comes from a sandbox.</div>
      </footer>
    </div>
  );
}




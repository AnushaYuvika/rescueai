import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ops, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { REASONS, LANGUAGES, fmtClock, timeAgo, scriptLang } from '../lib/format';
import { Icon, StatusBadge, OutcomeBadge, ReasonChip, Skeleton, Empty, ErrorNote, Spinner, Confirm } from '../components/ui';
import ShipmentPanel from '../components/Timeline';

const STATUS_FILTERS = [
  { id: '', label: 'All' },
  { id: 'ACTIVE', label: 'Live' },
  { id: 'attention', label: 'Needs team' },
  { id: 'RESOLVED', label: 'Resolved' },
  { id: 'OPTED_OUT', label: 'Opted out' },
  { id: 'CLOSED', label: 'Closed' },
];

function ListItem({ c, active, onClick }) {
  return (
    <li>
      <button className={`conv ${active ? 'active' : ''} ${c.needsAttention ? 'attn' : ''}`} onClick={onClick} aria-current={active ? 'true' : undefined}>
        <span className="conv-avatar" aria-hidden="true">{(c.customerName || '?').slice(0, 1)}</span>
        <span className="conv-info">
          <span className="conv-top"><strong className="truncate">{c.customerName || 'Customer'}</strong><time dateTime={c.lastMessageAt}>{timeAgo(c.lastMessageAt)}</time></span>
          <span className="conv-sub truncate"><span className="mono">{c.awb}</span> · {c.brand}</span>
          <span className="conv-tags">
            <StatusBadge status={c.status} />
            <ReasonChip reason={c.reasonCode} />
            {c.outcome && c.outcome !== 'OPTED_OUT' && <OutcomeBadge outcome={c.outcome} />}
            {c.unreadForOps > 0 && <span className="unread" aria-label={`${c.unreadForOps} unread`}>{c.unreadForOps}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function Message({ m }) {
  if (m.sender === 'SYSTEM') return <li className="tx-system">{m.text}</li>;
  const side = m.sender === 'CUSTOMER' ? 'cust' : m.sender === 'HUMAN' ? 'human' : 'agent';
  const who = m.sender === 'CUSTOMER' ? 'Customer' : m.sender === 'HUMAN' ? m.author || 'Team' : m.kind === 'REMINDER' ? 'Assistant · reminder' : 'Assistant';
  return (
    <li className={`tx ${side} pop-in`}>
      <div className="tx-who">
        <Icon name={side === 'cust' ? 'UserRound' : side === 'human' ? 'UserRoundCog' : 'Bot'} size={12} />
        {who}
        {m.channel === 'voice' && <span className="via"><Icon name="PhoneCall" size={10} /> on call</span>}
        <time dateTime={m.at}>{fmtClock(m.at)}</time>
      </div>
      <div className="tx-text" lang={scriptLang(m.text)}>{m.text}</div>
    </li>
  );
}

function ConversationView({ id, onBack, onChanged }) {
  const toast = useToast();
  const { data, error, loading, reload } = usePoll(() => ops.conversation(id), 3000, [id]);
  const [busy, setBusy] = useState('');
  const [draft, setDraft] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [tab, setTab] = useState('chat');
  const endRef = useRef(null);
  const c = data?.conversation;
  const messages = data?.messages || [];
  usePageTitle(c ? `${c.customerName} · ${c.awb}` : 'Inbox');

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, id]);

  const run = async (key, fn, okMsg) => {
    setBusy(key);
    try {
      await fn();
      if (okMsg) toast(okMsg, 'good');
      await reload();
      onChanged?.();
    } catch (e) {
      toast(errMessage(e), 'bad');
    } finally {
      setBusy('');
    }
  };

  if (loading && !data) return <div className="conv-skel"><Skeleton h={56} /><Skeleton h={320} style={{ marginTop: 12 }} /></div>;
  if (error && !data) return <div className="conv-skel"><ErrorNote error={error} onRetry={reload} /></div>;
  if (!c) return null;

  const live = c.status === 'ACTIVE';
  const mine = c.humanTakeover;
  const optedOut = c.status === 'OPTED_OUT';

  return (
    <div className="conv-view fade-in">
      <header className="conv-head">
        <button className="btn ghost sm back" onClick={onBack}><Icon name="ArrowLeft" size={14} /> All</button>
        <div className="grow">
          <h2 className="truncate">{c.customerName || 'Customer'} <span className="mono muted">{c.awb}</span></h2>
          <div className="conv-meta" role="group" aria-label="Conversation details" tabIndex={0}>
            <StatusBadge status={c.status} />
            {c.outcome && <OutcomeBadge outcome={c.outcome} />}
            <ReasonChip reason={c.reasonCode} />
            <span className="chip"><Icon name="Languages" size={12} />{c.language}</span>
            <span className="chip">{c.brand}</span>
            {c.phone && <span className="chip mono"><Icon name="Phone" size={12} />{c.phone}</span>}
          </div>
        </div>
        <a className="btn sm" href={c.chatPath} target="_blank" rel="noreferrer"><Icon name="ExternalLink" size={14} /> Customer view</a>
      </header>

      <div className="thread-tabs seg" role="tablist" aria-label="Conversation sections">
        <button role="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}>Conversation</button>
        <button role="tab" aria-selected={tab === 'details'} onClick={() => setTab('details')}>Shipment and timeline</button>
      </div>

      <div className="conv-body" data-tab={tab}>
        <section className="conv-main" aria-label="Conversation">
          {c.status === 'HANDED_OFF' && !mine && (
            <div className="escalation" role="alert">
              <Icon name="Hand" size={16} />
              <div><strong>Needs your team.</strong> {c.handoffReason ? `Reason: ${c.handoffReason.replace(/_/g, ' ').toLowerCase()}.` : ''} The assistant has stopped replying.</div>
              <button className="btn primary sm" onClick={() => setConfirm('takeover')} disabled={!!busy}>Take over</button>
            </div>
          )}
          <ol className="tx-list" aria-live="polite" aria-label="Messages" tabIndex={0}>
            {messages.map((m) => <Message key={m.id} m={m} />)}
            <li ref={endRef} aria-hidden="true" />
          </ol>

          {mine ? (
            <form className="compose" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) run('reply', async () => { await ops.reply(id, draft, 'Ops agent'); setDraft(''); }); }}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Reply to the customer as the Dellivery team" maxLength={500} aria-label="Reply to the customer" />
              <button className="btn primary" disabled={!draft.trim() || busy === 'reply'}>{busy === 'reply' ? <Spinner /> : <Icon name="SendHorizontal" size={15} />} Send</button>
            </form>
          ) : (
            <div className="compose locked"><Icon name="Lock" size={14} /> {optedOut ? 'The customer opted out. Messaging is blocked.' : live ? 'The assistant is handling this chat. Take over to reply yourself.' : 'This conversation is not live.'}</div>
          )}

          <div className="actions">
            {!mine && !optedOut && <button className="btn primary" onClick={() => setConfirm('takeover')} disabled={!!busy}><Icon name="UserRoundCog" size={15} /> Take over</button>}
            {mine && (
              <>
                <button className="btn good" onClick={() => setConfirm('resolve')} disabled={!!busy}><Icon name="CircleCheck" size={15} /> Mark resolved</button>
                <button className="btn" onClick={() => setConfirm('release')} disabled={!!busy}><Icon name="Bot" size={15} /> Hand back to assistant</button>
              </>
            )}
            {live && !c.reminderSentAt && <button className="btn ghost" onClick={() => run('remind', () => ops.remind(id), 'Reminder sent')} disabled={!!busy}><Icon name="BellRing" size={15} /> Send reminder</button>}
            {live && <button className="btn ghost" onClick={() => setConfirm('escalate')} disabled={!!busy}><Icon name="ArrowUpRight" size={15} /> Send to team</button>}
          </div>
        </section>

        <aside className="conv-side" aria-label="Shipment and timeline"><ShipmentPanel awb={c.awb} /></aside>
      </div>

      <Confirm open={confirm === 'takeover'} title="Take over this conversation?" text="The assistant stops replying. Your messages reach the customer as Dellivery support." confirmLabel="Take over" tone="primary" onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); run('takeover', () => ops.takeover(id, 'Ops agent'), 'You are now in control'); }} />
      <Confirm open={confirm === 'release'} title="Hand back to the assistant?" text="The assistant restarts the flow for this shipment from the beginning." confirmLabel="Hand back" onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); run('release', () => ops.release(id), 'The assistant is back'); }} />
      <Confirm open={confirm === 'resolve'} title="Mark as resolved?" text="Use this when you fixed the issue with the customer yourself. It counts as resolved by the team." confirmLabel="Mark resolved" tone="good" onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); run('resolve', () => ops.resolve(id, 'Resolved by ops agent'), 'Marked resolved'); }} />
      <Confirm open={confirm === 'escalate'} title="Send to the ops team now?" text="Skips the wait. The assistant stops, and the conversation appears under Needs team." confirmLabel="Send to team" tone="warn" onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); run('escalate', () => ops.escalate(id), 'Sent to the ops team'); }} />
    </div>
  );
}

export default function Inbox() {
  usePageTitle('Inbox');
  const [params, setParams] = useSearchParams();
  const selected = params.get('c');
  const [status, setStatus] = useState(params.get('status') || '');
  const [reason, setReason] = useState('');
  const [language, setLanguage] = useState('');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [showEval, setShowEval] = useState(false);

  useEffect(() => { const t = setTimeout(() => setDebounced(q), 250); return () => clearTimeout(t); }, [q]);

  const query = useMemo(() => {
    const p = { limit: 100 };
    if (status === 'attention') p.attention = 'true';
    else if (status) p.status = status;
    if (reason) p.reason = reason;
    if (language) p.language = language;
    if (debounced) p.q = debounced;
    if (!showEval) p.excludeEval = 'true';
    return p;
  }, [status, reason, language, debounced, showEval]);

  const { data, error, loading, reload } = usePoll(() => ops.conversations(query), 4000, [JSON.stringify(query)]);
  const items = data?.data || [];
  const select = (id) => { const n = new URLSearchParams(params); if (id) n.set('c', id); else n.delete('c'); setParams(n, { replace: true }); };

  return (
    <div className={`inbox ${selected ? 'has-selection' : ''}`}>
      <section className="inbox-list" aria-label="Conversations">
        <div className="inbox-filters">
          <h1 className="inbox-title">Inbox</h1>
          <div className="search">
            <Icon name="Search" size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search AWB, name or brand" aria-label="Search conversations" />
            {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="Clear search"><Icon name="X" size={14} /></button>}
          </div>
          <div className="seg" role="tablist" aria-label="Status">
            {STATUS_FILTERS.map((f) => <button key={f.id} role="tab" aria-selected={status === f.id} onClick={() => setStatus(f.id)}>{f.label}</button>)}
          </div>
          <div className="selects">
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Failure reason">
              <option value="">All reasons</option>
              {Object.entries(REASONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
              <option value="">All languages</option>
              {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.id}</option>)}
            </select>
          </div>
          <label className="check"><input type="checkbox" checked={showEval} onChange={(e) => setShowEval(e.target.checked)} /> Include automated test chats</label>
        </div>

        <div className="list-meta"><span className="live-dot" /> Live · {data?.total ?? 0} conversations</div>
        <ErrorNote error={error} onRetry={reload} />
        <ul className="list">
          {loading && !data && [0, 1, 2, 3].map((i) => <li key={i}><Skeleton h={84} r={10} style={{ marginBottom: 8 }} /></li>)}
          {items.map((c) => <ListItem key={c.id} c={c} active={c.id === selected} onClick={() => select(c.id)} />)}
        </ul>
        {data && items.length === 0 && (
          <Empty icon="MessageSquareDashed" title="No conversations match" text="Start one from Failed deliveries, or play a customer in the Demo Studio.">
            <Link className="btn primary sm" to="/app/studio"><Icon name="Clapperboard" size={14} /> Open Demo Studio</Link>
          </Empty>
        )}
      </section>

      <section className="inbox-thread">
        {selected ? (
          <ConversationView key={selected} id={selected} onBack={() => select(null)} onChanged={reload} />
        ) : (
          <Empty icon="MessagesSquare" title="Pick a conversation" text="You will see the full chat, every transport system update and the shipment timeline. You can take over at any time." />
        )}
      </section>
    </div>
  );
}



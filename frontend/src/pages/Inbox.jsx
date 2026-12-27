import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ops, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { REASONS, LANGUAGES, fmtClock, timeAgo } from '../lib/format';
import { Icon, StatusBadge, OutcomeBadge, ReasonChip, Skeleton, Empty, ErrorNote, Spinner, Confirm } from '../components/ui';
import { useToast } from '../hooks/useToast';
import ShipmentPanel from '../components/Timeline';

const STATUS_FILTERS = [
  { id: '', label: 'All' },
  { id: 'ACTIVE', label: 'Live' },
  { id: 'attention', label: 'Needs team' },
  { id: 'RESOLVED', label: 'Resolved' },
  { id: 'OPTED_OUT', label: 'Opted out' },
  { id: 'CLOSED', label: 'Closed' },
];

function ListItem({ c, active, onClick, index }) {
  return (
    <button className={`conv ${active ? 'active' : ''} ${c.needsAttention ? 'attn' : ''}`} onClick={onClick} style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}>
      <div className="conv-avatar">{(c.customerName || '?').slice(0, 1)}</div>
      <div className="conv-main">
        <div className="conv-top">
          <strong>{c.customerName || 'Customer'}</strong>
          <time>{timeAgo(c.lastMessageAt)}</time>
        </div>
        <div className="conv-sub">
          <span className="mono">{c.awb}</span>
          <span>· {c.brand}</span>
        </div>
        <div className="conv-tags">
          <StatusBadge status={c.status} />
          <ReasonChip reason={c.reasonCode} />
          {c.outcome && c.outcome !== 'OPTED_OUT' && <OutcomeBadge outcome={c.outcome} />}
          {c.unreadForOps > 0 && <span className="unread">{c.unreadForOps}</span>}
        </div>
      </div>
    </button>
  );
}

function Message({ m }) {
  if (m.sender === 'SYSTEM') return <div className="tx-system">{m.text}</div>;
  const side = m.sender === 'CUSTOMER' ? 'cust' : 'agent';
  const who = m.sender === 'CUSTOMER' ? 'Customer' : m.sender === 'HUMAN' ? m.author || 'Team' : m.kind === 'REMINDER' ? 'Assistant · reminder' : 'Assistant';
  return (
    <div className={`tx ${side} ${m.sender === 'HUMAN' ? 'human' : ''} pop-in`}>
      <div className="tx-who">{who}{m.channel === 'voice' && <span className="via"><Icon name="PhoneCall" size={10} /> on call</span>}<time>{fmtClock(m.at)}</time></div>
      <div className="tx-text">{m.text}</div>
    </div>
  );
}

function ConversationView({ id, onBack, onChanged }) {
  const toast = useToast();
  const { data, error, loading, reload } = usePoll(() => ops.conversation(id), 3000, [id]);
  const [busy, setBusy] = useState('');
  const [draft, setDraft] = useState('');
  const [confirm, setConfirm] = useState(null);
  const endRef = useRef(null);
  const c = data?.conversation;
  const messages = data?.messages || [];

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

  if (loading && !data) return <div className="detail"><Skeleton h={60} /><Skeleton h={300} style={{ marginTop: 12 }} /></div>;
  if (error && !data) return <div className="detail"><ErrorNote error={error} onRetry={reload} /></div>;
  if (!c) return null;

  const live = c.status === 'ACTIVE';
  const mine = c.humanTakeover;
  const finished = ['OPTED_OUT'].includes(c.status);

  return (
    <div className="detail fade-in">
      <header className="detail-head">
        <button className="btn ghost sm back" onClick={onBack}><Icon name="ArrowLeft" size={14} /> All</button>
        <div className="grow">
          <h2>{c.customerName || 'Customer'} <span className="mono muted">{c.awb}</span></h2>
          <div className="detail-tags">
            <StatusBadge status={c.status} />
            <ReasonChip reason={c.reasonCode} />
            <span className="chip"><Icon name="Languages" size={12} />{c.language}</span>
            <span className="chip">{c.brand}</span>
            {c.phone && <span className="chip mono"><Icon name="Phone" size={12} />{c.phone}</span>}
            {c.outcome && <OutcomeBadge outcome={c.outcome} />}
          </div>
        </div>
        <a className="btn ghost sm" href={c.chatPath} target="_blank" rel="noreferrer" title="Open the customer's chat"><Icon name="ExternalLink" size={14} /> Customer chat</a>
      </header>

      {c.handoffReason && c.status === 'HANDED_OFF' && !mine && (
        <div className="callout warn"><Icon name="Hand" size={16} /> Needs the team: <strong>{c.handoffReason.replace(/_/g, ' ').toLowerCase()}</strong>. Take over to reply.</div>
      )}

      <div className="detail-grid">
        <section className="card transcript">
          <div className="panel-title"><Icon name="MessagesSquare" size={15} /> Conversation <span className="muted small">· read-only until you take over</span></div>
          <div className="tx-list">
            {messages.map((m) => <Message key={m.id} m={m} />)}
            <div ref={endRef} />
          </div>

          {mine ? (
            <form className="compose" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) run('reply', async () => { await ops.reply(id, draft, 'Ops agent'); setDraft(''); }); }}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Reply to the customer as the Dellivery team…" maxLength={500} aria-label="Reply" />
              <button className="btn primary" disabled={!draft.trim() || busy === 'reply'}>{busy === 'reply' ? <Spinner /> : <Icon name="SendHorizontal" size={15} />} Send</button>
            </form>
          ) : (
            <div className="compose locked"><Icon name="Lock" size={14} /> {finished ? 'Customer opted out. Messaging is blocked.' : 'The assistant is handling this chat.'}</div>
          )}

          <div className="actions">
            {!mine && !finished && (
              <button className="btn warn" onClick={() => setConfirm('takeover')} disabled={!!busy}><Icon name="UserRoundCog" size={15} /> Take over</button>
            )}
            {mine && (
              <>
                <button className="btn" onClick={() => setConfirm('release')} disabled={!!busy}><Icon name="Bot" size={15} /> Hand back to assistant</button>
                <button className="btn good" onClick={() => setConfirm('resolve')} disabled={!!busy}><Icon name="CircleCheck" size={15} /> Mark resolved</button>
              </>
            )}
            {live && !c.reminderSentAt && (
              <button className="btn ghost" onClick={() => run('remind', () => ops.remind(id), 'Reminder sent')} disabled={!!busy} title="Send the one allowed reminder now"><Icon name="BellRing" size={15} /> Send reminder now</button>
            )}
            {live && (
              <button className="btn ghost" onClick={() => setConfirm('escalate')} disabled={!!busy}><Icon name="ArrowUpRight" size={15} /> Send to team</button>
            )}
          </div>
        </section>

        <aside className="card side"><ShipmentPanel awb={c.awb} /></aside>
      </div>

      <Confirm
        open={confirm === 'takeover'}
        title="Take over this conversation?"
        text="The assistant stops replying. Messages you send appear in the customer's chat as Dellivery support."
        confirmLabel="Take over"
        tone="warn"
        onCancel={() => setConfirm(null)}
        onConfirm={() => { setConfirm(null); run('takeover', () => ops.takeover(id, 'Ops agent'), 'You are now in control'); }}
      />
      <Confirm
        open={confirm === 'release'}
        title="Hand back to the assistant?"
        text="The assistant restarts from the beginning of the flow for this shipment."
        confirmLabel="Hand back"
        onCancel={() => setConfirm(null)}
        onConfirm={() => { setConfirm(null); run('release', () => ops.release(id), 'Assistant is back'); }}
      />
      <Confirm
        open={confirm === 'resolve'}
        title="Mark as resolved?"
        text="Use this when you fixed the issue with the customer yourself. It counts as resolved by the team."
        confirmLabel="Mark resolved"
        tone="good"
        onCancel={() => setConfirm(null)}
        onConfirm={() => { setConfirm(null); run('resolve', () => ops.resolve(id, 'Resolved by ops agent'), 'Marked resolved'); }}
      />
      <Confirm
        open={confirm === 'escalate'}
        title="Send to the ops team now?"
        text="Skips the wait. The assistant stops and the conversation shows up under Needs team."
        confirmLabel="Send to team"
        tone="warn"
        onCancel={() => setConfirm(null)}
        onConfirm={() => { setConfirm(null); run('escalate', () => ops.escalate(id), 'Sent to the ops team'); }}
      />
    </div>
  );
}

export default function Inbox() {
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

  const { data, error, loading, reload } = usePoll(
    () => ops.conversations(query),
    4000,
    [JSON.stringify(query), showEval],
  );
  const items = data?.data || [];
  const select = (id) => { const n = new URLSearchParams(params); if (id) n.set('c', id); else n.delete('c'); setParams(n, { replace: true }); };

  return (
    <div className={`inbox ${selected ? 'has-selection' : ''}`}>
      <div className="inbox-list">
        <div className="filters">
          <div className="search">
            <Icon name="Search" size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search AWB, name or brand" aria-label="Search" />
            {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="Clear"><Icon name="X" size={14} /></button>}
          </div>
          <div className="seg" role="tablist">
            {STATUS_FILTERS.map((f) => (
              <button key={f.id} role="tab" aria-selected={status === f.id} className={status === f.id ? 'on' : ''} onClick={() => setStatus(f.id)}>{f.label}</button>
            ))}
          </div>
          <div className="selects">
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
              <option value="">All reasons</option>
              {Object.entries(REASONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
              <option value="">All languages</option>
              {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.id}</option>)}
            </select>
          </div>
          <label className="check small"><input type="checkbox" checked={showEval} onChange={(e) => setShowEval(e.target.checked)} /> Include automated test chats</label>
        </div>

        <div className="list-meta"><span className="live-dot" /> Live · {data?.total ?? 0} conversations</div>
        <ErrorNote error={error} onRetry={reload} />
        <div className="list">
          {loading && !data && [0, 1, 2, 3].map((i) => <Skeleton key={i} h={84} style={{ marginBottom: 8 }} />)}
          {data && items.length === 0 && (
            <Empty icon="MessageSquareDashed" title="No conversations match" text="Start one from Shipments, or play a customer in the Demo Studio.">
              <Link className="btn primary sm" to="/studio"><Icon name="Clapperboard" size={14} /> Open Demo Studio</Link>
            </Empty>
          )}
          {items.map((c, i) => <ListItem key={c.id} c={c} index={i} active={c.id === selected} onClick={() => select(c.id)} />)}
        </div>
      </div>

      <div className="inbox-detail">
        {selected ? (
          <ConversationView key={selected} id={selected} onBack={() => select(null)} onChanged={reload} />
        ) : (
          <Empty icon="MessagesSquare" title="Pick a conversation" text="You will see the full chat, every TMS write and the shipment timeline. You can take over at any time." />
        )}
      </div>
    </div>
  );
}






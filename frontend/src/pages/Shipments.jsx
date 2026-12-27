import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ops, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { REASONS, fmtDateTime, inr } from '../lib/format';
import { Icon, ReasonChip, Skeleton, Empty, ErrorNote, Spinner } from '../components/ui';
import { useToast } from '../hooks/useToast';

export default function Shipments() {
  const toast = useToast();
  const nav = useNavigate();
  const [reason, setReason] = useState('');
  const [brand, setBrand] = useState('');
  const [contacted, setContacted] = useState('');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [syncing, setSyncing] = useState(false);
  const autoSynced = useRef(false);

  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 250); return () => clearTimeout(t); }, [q]);
  const params = { reason: reason || undefined, brand: brand || undefined, contacted: contacted || undefined, q: dq || undefined, page, limit: 25 };
  const { data, error, loading, reload } = usePoll(() => ops.ndrs(params), 8000, [JSON.stringify(params)]);
  const rows = data?.data || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / 25));

  const contact = async (n) => {
    setBusy(n.id);
    try {
      const r = await ops.contact(n.id);
      toast(r.created ? `Opening message sent to ${n.customerName}` : 'A conversation is already open', 'good');
      nav(`/inbox?c=${r.conversationId}`);
    } catch (e) {
      toast(errMessage(e), 'bad');
    } finally {
      setBusy('');
    }
  };

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await ops.syncNdrs(8); // 8 pages = 400 NDRs, about 15 seconds at the TMS rate limit
      toast(`Synced ${r.fetched} NDRs from the TMS (${r.inserted} new)`, 'good');
      reload();
    } catch (e) {
      toast(errMessage(e, 'Sync failed'), 'bad');
    } finally {
      setSyncing(false);
    }
  };

  // First visit with an empty feed: load it once so nobody has to know to press Sync.
  const emptyFeed = data && data.total === 0 && !reason && !brand && !dq && !contacted;
  useEffect(() => {
    if (emptyFeed && !autoSynced.current) {
      autoSynced.current = true;
      sync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyFeed]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Failed deliveries</h1>
          <p className="muted">NDR events pulled from the TMS. Contact a customer to start the right conversation for the failure reason.</p>
        </div>
        <button className="btn" onClick={sync} disabled={syncing}>{syncing ? <Spinner /> : <Icon name="RefreshCw" size={15} />} Sync from TMS</button>
      </div>

      <div className="card toolbar">
        <div className="search wide"><Icon name="Search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search AWB" aria-label="Search AWB" /></div>
        <select value={reason} onChange={(e) => { setReason(e.target.value); setPage(1); }} aria-label="Reason">
          <option value="">All reasons</option>
          {Object.entries(REASONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select value={brand} onChange={(e) => { setBrand(e.target.value); setPage(1); }} aria-label="Brand">
          <option value="">All brands</option>
          {(data?.brands || []).map((b) => <option key={b}>{b}</option>)}
        </select>
        <select value={contacted} onChange={(e) => { setContacted(e.target.value); setPage(1); }} aria-label="Contacted">
          <option value="">Contacted or not</option>
          <option value="false">Not contacted yet</option>
          <option value="true">Already contacted</option>
        </select>
        <span className="grow" />
        <span className="muted small">{data?.total ?? 0} shipments</span>
      </div>

      <ErrorNote error={error} onRetry={reload} />
      <div className="card table-wrap">
        <table className="table">
          <thead><tr><th>AWB</th><th>Customer</th><th>Brand</th><th>Reason</th><th>Failed at</th><th className="num">COD</th><th /></tr></thead>
          <tbody>
            {loading && !data && [0, 1, 2, 3, 4, 5].map((i) => <tr key={i}><td colSpan={7}><Skeleton h={22} /></td></tr>)}
            {rows.map((n, i) => (
              <tr key={n.id} className="rise" style={{ animationDelay: `${Math.min(i, 12) * 22}ms` }}>
                <td className="mono">{n.awb}</td>
                <td><strong>{n.customerName}</strong><div className="muted small">{n.city} · {n.phone}</div></td>
                <td>{n.brand}</td>
                <td><ReasonChip reason={n.reasonCode} /><div className="muted small remark">{n.courierRemark}</div></td>
                <td className="muted small">{fmtDateTime(n.attemptedAt)}<div>Attempt {n.attemptNo}</div></td>
                <td className="num">{inr(n.codAmount)}</td>
                <td className="end">
                  {n.conversationId ? (
                    <button className="btn ghost sm" onClick={() => nav(`/inbox?c=${n.conversationId}`)}>Open chat <Icon name="ChevronRight" size={13} /></button>
                  ) : (
                    <button className="btn primary sm" onClick={() => contact(n)} disabled={busy === n.id}>{busy === n.id ? <Spinner /> : <Icon name="Send" size={13} />} Contact</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {syncing && rows.length === 0 && (
          <div className="empty fade-in"><Spinner size={22} /><h4 style={{ marginTop: 12 }}>Loading failed deliveries from the TMS…</h4><p>The TMS allows 30 requests a minute, so this takes about 15 seconds.</p></div>
        )}
        {data && rows.length === 0 && !syncing && (
          <Empty icon="PackageSearch" title="No shipments here" text={data.total === 0 && !reason && !brand && !dq && !contacted ? 'The feed is empty. Press "Sync from TMS" to load the NDR events.' : 'Nothing matches these filters.'} />
        )}
      </div>

      {pages > 1 && (
        <div className="pager">
          <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><Icon name="ChevronLeft" size={14} /> Prev</button>
          <span className="muted small">Page {page} of {pages}</span>
          <button className="btn ghost sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next <Icon name="ChevronRight" size={14} /></button>
        </div>
      )}
    </div>
  );
}





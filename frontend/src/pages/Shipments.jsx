import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ops, errMessage } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { REASONS, fmtDateTime, inr } from '../lib/format';
import { Icon, ReasonChip, Skeleton, Empty, ErrorNote, Spinner } from '../components/ui';

const PAGE = 25;

export default function Shipments() {
  usePageTitle('Failed deliveries');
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
  const params = { reason: reason || undefined, brand: brand || undefined, contacted: contacted || undefined, q: dq || undefined, page, limit: PAGE };
  const { data, error, loading, reload } = usePoll(() => ops.ndrs(params), 8000, [JSON.stringify(params)]);
  const rows = data?.data || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / PAGE));
  const filtered = Boolean(reason || brand || dq || contacted);

  const contact = async (n) => {
    setBusy(n.id);
    try {
      const r = await ops.contact(n.id);
      toast(r.created ? `Opening message sent to ${n.customerName}` : 'A conversation is already open', 'good');
      nav(`/app/inbox?c=${r.conversationId}`);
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
      toast(`Synced ${r.fetched} failed deliveries from the transport system (${r.inserted} new)`, 'good');
      reload();
    } catch (e) {
      toast(errMessage(e, 'Sync failed'), 'bad');
    } finally {
      setSyncing(false);
    }
  };

  const emptyFeed = data && data.total === 0 && !filtered;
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
          <p>Delivery failures from the transport system. Contact a customer to start the right conversation for the failure reason.</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={sync} disabled={syncing}>{syncing ? <Spinner /> : <Icon name="RefreshCw" size={15} />} Sync from transport system</button>
        </div>
      </div>

      <div className="card flush">
        <div className="toolbar">
          <div className="search grow" style={{ maxWidth: 320 }}>
            <Icon name="Search" size={15} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by AWB" aria-label="Search by AWB" />
          </div>
          <select value={reason} onChange={(e) => { setReason(e.target.value); setPage(1); }} aria-label="Failure reason">
            <option value="">All reasons</option>
            {Object.entries(REASONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <select value={brand} onChange={(e) => { setBrand(e.target.value); setPage(1); }} aria-label="Brand">
            <option value="">All brands</option>
            {(data?.brands || []).map((b) => <option key={b}>{b}</option>)}
          </select>
          <select value={contacted} onChange={(e) => { setContacted(e.target.value); setPage(1); }} aria-label="Contact status">
            <option value="">Contacted or not</option>
            <option value="false">Not contacted yet</option>
            <option value="true">Already contacted</option>
          </select>
          <span className="hint small toolbar-count">{data?.total ?? 0} shipments</span>
        </div>

        <ErrorNote error={error} onRetry={reload} />
        <div className="table-wrap">
          <table className="table responsive">
            <thead>
              <tr><th scope="col">Shipment</th><th scope="col">Customer</th><th scope="col">Failure</th><th scope="col">Failed</th><th scope="col" className="num">COD</th><th scope="col"><span className="sr-only">Action</span></th></tr>
            </thead>
            <tbody>
              {loading && !data && [0, 1, 2, 3, 4, 5].map((i) => <tr key={i}><td colSpan={6}><Skeleton h={22} /></td></tr>)}
              {rows.map((n) => (
                <tr key={n.id}>
                  <td data-label="Shipment"><span className="mono strong">{n.awb}</span><div className="muted small">{n.brand}</div></td>
                  <td data-label="Customer"><strong>{n.customerName}</strong><div className="muted small">{n.city} · <span className="mono">{n.phone}</span></div></td>
                  <td data-label="Failure"><ReasonChip reason={n.reasonCode} /><div className="muted small remark">{n.courierRemark}</div></td>
                  <td data-label="Failed" className="small">{fmtDateTime(n.attemptedAt)}<div className="muted">Attempt {n.attemptNo}</div></td>
                  <td data-label="COD" className="num">{inr(n.codAmount)}</td>
                  <td className="end row-action">
                    {n.conversationId ? (
                      <button className="btn sm" onClick={() => nav(`/app/inbox?c=${n.conversationId}`)}>Open chat <Icon name="ChevronRight" size={13} /></button>
                    ) : (
                      <button className="btn sm" onClick={() => contact(n)} disabled={busy === n.id}>{busy === n.id ? <Spinner /> : <Icon name="Send" size={13} />} Contact</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {syncing && rows.length === 0 && (
            <div className="empty fade-in"><Spinner size={22} /><h4>Loading failed deliveries…</h4><p>The transport system allows 30 requests a minute, so this takes about 15 seconds.</p></div>
          )}
          {data && rows.length === 0 && !syncing && (
            <Empty icon="PackageSearch" title="No shipments here" text={emptyFeed ? 'The feed is empty. Use Sync from transport system to load failed deliveries.' : 'Nothing matches these filters.'} />
          )}
        </div>
      </div>

      {pages > 1 && (
        <nav className="pager" aria-label="Pagination">
          <button className="btn sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><Icon name="ChevronLeft" size={14} /> Previous</button>
          <span className="muted small">Page {page} of {pages}</span>
          <button className="btn sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next <Icon name="ChevronRight" size={14} /></button>
        </nav>
      )}
    </div>
  );
}


import { useState } from 'react';
import { NavLink, Link, Outlet, useLocation } from 'react-router-dom';
import { ops, isDemo } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { Icon } from './ui';
import Logo from './Logo';
import WakeBanner from './WakeBanner';

const GROUPS = [
  { label: 'Operate', items: [
    { to: '/app', label: 'Overview', icon: 'LayoutDashboard', end: true },
    { to: '/app/inbox', label: 'Inbox', icon: 'MessagesSquare', badge: true },
    { to: '/app/shipments', label: 'Shipments', icon: 'PackageX' },
  ] },
  { label: 'Try', items: [{ to: '/app/studio', label: 'Demo Studio', icon: 'Clapperboard' }] },
  { label: 'Configure', items: [
    { to: '/app/brands', label: 'Brand settings', icon: 'SlidersHorizontal' },
    { to: '/app/quality', label: 'Quality and safety', icon: 'ShieldCheck' },
  ] },
];

export default function Shell({ onLogout }) {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const { data: m } = usePoll(() => ops.metrics(), 10000);
  const close = () => setOpen(false);

  return (
    <div className="shell">
      <WakeBanner />
      <header className="appbar">
        <Logo to="/app" size="sm" />
        <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="sidebar">
          <Icon name={open ? 'X' : 'Menu'} size={20} />
        </button>
      </header>
      {open && <div className="scrim fade-in" onClick={close} />}

      <aside id="sidebar" className={`sidebar ${open ? 'open' : ''}`} aria-label="Primary">
        <div className="sidebar-logo"><Logo to="/app" onClick={close} /></div>
        <nav>
          {GROUPS.map((g) => (
            <div key={g.label} className="nav-group">
              <div className="nav-label">{g.label}</div>
              {g.items.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav ${isActive ? 'active' : ''}`} onClick={close}>
                  <Icon name={n.icon} size={16} />
                  <span>{n.label}</span>
                  {n.badge && m?.needsAttention > 0 && <span className="unread" aria-label={`${m.needsAttention} need your team`}>{m.needsAttention}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <div className="side-stat"><span className="live-dot" /> <b>{m?.active ?? 0}</b> live {m?.active === 1 ? 'chat' : 'chats'}</div>
          {isDemo() && <div className="side-note"><Icon name="Sparkles" size={13} /> Demo session. Sandbox data only.</div>}
          <Link className="nav small" to="/" onClick={close}><Icon name="ArrowLeft" size={16} /> Back to site</Link>
          <button className="nav small" onClick={onLogout}><Icon name="LogOut" size={16} /> Sign out</button>
        </div>
      </aside>

      <main id="main" className="main" tabIndex={-1}>
        <div key={loc.pathname} className="route-fade"><Outlet /></div>
      </main>
    </div>
  );
}

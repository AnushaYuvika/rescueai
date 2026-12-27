import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ops, isDemo } from '../lib/api';
import { usePoll } from '../hooks/usePoll';
import { Icon } from './ui';
import WakeBanner from './WakeBanner';

const NAV = [
  { to: '/', label: 'Overview', icon: 'LayoutDashboard', end: true },
  { to: '/inbox', label: 'Inbox', icon: 'MessagesSquare' },
  { to: '/shipments', label: 'Shipments', icon: 'PackageX' },
  { to: '/studio', label: 'Demo Studio', icon: 'Clapperboard' },
  { to: '/brands', label: 'Brands', icon: 'SlidersHorizontal' },
  { to: '/quality', label: 'Quality', icon: 'ShieldCheck' },
];

export default function Shell({ onLogout }) {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const { data: m } = usePoll(() => ops.metrics(), 10000);

  return (
    <div className="shell">
      <WakeBanner />
      <button className="menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>
        <Icon name={open ? 'X' : 'Menu'} size={20} />
      </button>
      {open && <div className="scrim fade-in" onClick={() => setOpen(false)} />}
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brandmark">
          <span className="logo"><Icon name="LifeBuoy" size={20} /></span>
          <div><strong>RescueAI</strong><small>for Dellivery</small></div>
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav ${isActive ? 'active' : ''}`} onClick={() => setOpen(false)}>
              <Icon name={n.icon} size={17} />
              <span>{n.label}</span>
              {n.to === '/inbox' && m?.needsAttention > 0 && <span className="unread">{m.needsAttention}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          <div className="side-card">
            <Icon name="Radio" size={14} />
            <span><b>{m?.active ?? 0}</b> live chats</span>
          </div>
          {isDemo() && <div className="demo-chip"><Icon name="Sparkles" size={13} /> Demo session</div>}
          <button className="btn ghost sm full" onClick={onLogout}><Icon name="LogOut" size={14} /> Sign out</button>
        </div>
      </aside>
      <main className="main"><div key={loc.pathname} className="route-fade"><Outlet /></div></main>
    </div>
  );
}



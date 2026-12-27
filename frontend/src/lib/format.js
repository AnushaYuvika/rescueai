export const REASONS = {
  CUSTOMER_NOT_REACHABLE: { label: 'Not reachable', icon: 'PhoneOff', hint: 'Courier could not reach the customer' },
  ADDRESS_ISSUE: { label: 'Address issue', icon: 'MapPin', hint: 'Address wrong or incomplete' },
  COD_NOT_READY: { label: 'COD not ready', icon: 'Wallet', hint: 'Customer had no cash at the door' },
  CUSTOMER_REFUSED: { label: 'Refused', icon: 'Ban', hint: 'Customer refused or says never ordered' },
  FUTURE_DELIVERY_REQUESTED: { label: 'Later delivery', icon: 'CalendarClock', hint: 'Customer asked for another day' },
};

export const OUTCOMES = {
  RESCHEDULED: { label: 'Re-attempt booked', tone: 'good' },
  ADDRESS_UPDATED: { label: 'Address fixed', tone: 'good' },
  PREPAID_SWITCHED: { label: 'Switched to prepaid', tone: 'good' },
  RTO_CONFIRMED: { label: 'RTO confirmed', tone: 'bad' },
  OPTED_OUT: { label: 'Opted out', tone: 'muted' },
  CLOSED_ABUSE: { label: 'Closed (abusive)', tone: 'warn' },
  NO_REPLY_ESCALATED: { label: 'No reply', tone: 'warn' },
  HUMAN_RESOLVED: { label: 'Resolved by team', tone: 'good' },
};

export const STATUSES = {
  ACTIVE: { label: 'Live', tone: 'live' },
  RESOLVED: { label: 'Resolved', tone: 'good' },
  HANDED_OFF: { label: 'With team', tone: 'warn' },
  OPTED_OUT: { label: 'Opted out', tone: 'muted' },
  CLOSED: { label: 'Closed', tone: 'bad' },
};

export const LANGUAGES = [
  { id: 'English', code: 'en', label: 'English', sample: 'Hello' },
  { id: 'Hinglish', code: 'hinglish', label: 'Hinglish', sample: 'Namaste' },
  { id: 'Hindi', code: 'hi', label: 'हिन्दी', sample: 'नमस्ते' },
  { id: 'Tamil', code: 'ta', label: 'தமிழ்', sample: 'வணக்கம்' },
];

export const TIMELINE_META = {
  NDR_RECEIVED: { label: 'Delivery failed', tone: 'bad', icon: 'PackageX' },
  CONVERSATION_STARTED: { label: 'Conversation started', tone: 'info', icon: 'MessageCircle' },
  MESSAGE_IN: { label: 'Customer replied', tone: 'muted', icon: 'CornerDownLeft' },
  MESSAGE_OUT: { label: 'Assistant replied', tone: 'muted', icon: 'Bot' },
  INTENT: { label: 'Intent understood', tone: 'info', icon: 'Sparkles' },
  PROPOSAL: { label: 'Read back for confirmation', tone: 'info', icon: 'ListChecks' },
  TMS_WRITE_OK: { label: 'Written to TMS', tone: 'good', icon: 'DatabaseZap' },
  TMS_WRITE_FAILED: { label: 'TMS write failed', tone: 'bad', icon: 'TriangleAlert' },
  REMINDER_SENT: { label: 'Reminder sent', tone: 'warn', icon: 'BellRing' },
  ESCALATED: { label: 'Sent to ops team', tone: 'warn', icon: 'ArrowUpRight' },
  HANDOFF: { label: 'Handed to team', tone: 'warn', icon: 'UserRoundCog' },
  HUMAN_TAKEOVER: { label: 'Team took over', tone: 'warn', icon: 'UserRoundCog' },
  HUMAN_REPLY: { label: 'Team replied', tone: 'info', icon: 'UserRound' },
  RELEASED_TO_BOT: { label: 'Back to assistant', tone: 'info', icon: 'Bot' },
  VOICE_CALL_STARTED: { label: 'Call started', tone: 'info', icon: 'PhoneCall' },
  VOICE_CALL_ENDED: { label: 'Call ended', tone: 'muted', icon: 'PhoneOff' },
  RESOLVED: { label: 'Resolved', tone: 'good', icon: 'CircleCheck' },
  OPTED_OUT: { label: 'Customer opted out', tone: 'muted', icon: 'BellOff' },
  CLOSED_ABUSE: { label: 'Closed politely', tone: 'warn', icon: 'ShieldAlert' },
  PINCODE_UNSERVICEABLE: { label: 'Pincode not serviceable', tone: 'warn', icon: 'MapPinOff' },
  PINCODE_CHECK_SKIPPED: { label: 'Pincode check skipped', tone: 'warn', icon: 'MapPinOff' },
  DELIVERY_FAILED: { label: 'Delivery failed', tone: 'bad', icon: 'PackageX' },
  REATTEMPT_SCHEDULED: { label: 'Re-attempt scheduled', tone: 'good', icon: 'CalendarCheck' },
  ADDRESS_UPDATED: { label: 'Address updated', tone: 'good', icon: 'MapPinCheck' },
  PAYMENT_LINK_SENT: { label: 'Payment link sent', tone: 'good', icon: 'Link' },
  RTO_CONFIRMED: { label: 'RTO confirmed', tone: 'bad', icon: 'Undo2' },
  CUSTOMER_OPTED_OUT: { label: 'Opted out in TMS', tone: 'muted', icon: 'BellOff' },
};

export const timelineMeta = (type) =>
  TIMELINE_META[type] || { label: String(type || 'Event').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()), tone: 'muted', icon: 'Dot' };

export function timeAgo(date) {
  if (!date) return '';
  const s = Math.max(0, (Date.now() - new Date(date).getTime()) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${Math.floor(s)}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const fmtClock = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '');
export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) : '';

export function fmtMinutes(m) {
  if (m === null || m === undefined) return '–';
  if (m < 1) return '<1 min';
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  return `${h}h ${Math.round(m % 60)}m`;
}

export const inr = (n) => (n === null || n === undefined ? '–' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);


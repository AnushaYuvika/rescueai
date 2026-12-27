import { Link } from 'react-router-dom';

/**
 * RescueAI mark + wordmark. The mark is the supplied brand symbol: the turn of the R signals
 * another delivery attempt. Keep clear space of a quarter of the mark's width around it.
 * Below ~120px wide, use label={false} (mark only).
 */
export function Mark({ size = 32 }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" focusable="false">
      <rect width="48" height="48" rx="12" fill="#fa5021" />
      <path fill="#fff" d="M8 35V23Q8 12 19 12H29V6L41 16L29 26V20H20Q16 20 16 24V35ZM20 27H29L39 38H28Z" />
    </svg>
  );
}

export default function Logo({ to = '/', size = '', reverse = false, label = true, onClick }) {
  return (
    <Link to={to} className={`logo ${size} ${reverse ? 'reverse' : ''}`} aria-label="RescueAI home" onClick={onClick}>
      <Mark />
      {label && <span>RescueAI</span>}
    </Link>
  );
}

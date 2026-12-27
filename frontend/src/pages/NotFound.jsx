import { Link } from 'react-router-dom';
import { usePageTitle } from '../hooks/usePageTitle';
import { Icon } from '../components/ui';
import Logo from '../components/Logo';

export default function NotFound({ inApp = false }) {
  usePageTitle('Page not found');
  return (
    <div className="notfound">
      {!inApp && <Logo to="/" />}
      <span className="label">404</span>
      <h1>This page took a wrong turn</h1>
      <p>The link may be old or mistyped. Your deliveries are fine.</p>
      <div className="page-actions">
        <Link className="btn primary" to={inApp ? '/app' : '/'}><Icon name="ArrowLeft" size={15} /> {inApp ? 'Back to overview' : 'Back to the site'}</Link>
      </div>
    </div>
  );
}

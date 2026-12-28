import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth, useSessionUser } from '../../store/AuthContext';
import { useLocale } from '../../hooks/useLocale';
import { grantsKnown } from '../../utils/access';
import { LoadingState } from './States';

function PageMessage({ titleKey, messageKey }) {
  const { t, dir } = useLocale();
  return (
    <div className="page-container" dir={dir}>
      <div className="card" role="alert" style={{ maxWidth: '560px', marginInline: 'auto', textAlign: 'center', padding: '32px 20px' }}>
        <h1 style={{ fontSize: '1.4rem' }}>{t(titleKey)}</h1>
        <p style={{ color: 'var(--color-text-secondary)', margin: '12px 0 20px' }}>{t(messageKey)}</p>
        <Link className="btn btn-primary" to="/">{t('navigation.noAccess.home')}</Link>
      </div>
    </div>
  );
}

export const NoAccess = () => <PageMessage titleKey="navigation.noAccess.title" messageKey="navigation.noAccess.message" />;
export const NotFound = () => <PageMessage titleKey="navigation.notFound.title" messageKey="navigation.notFound.message" />;

// Page guard: `allow(user, routeParams)`. Presentation only; the API authorizes every call. While the first permission
// refresh is running a refusal waits for it, so newly granted pages do not flash "no access".
export function RequireAccess({ allow, children }) {
  const user = useSessionUser();
  const { verifying } = useAuth();
  const params = useParams();
  if (allow(user, params)) return children;
  return verifying ? <LoadingState /> : <NoAccess />;
}

// Sessions stored before the API returned grants have nothing to check: the page opens and the API decides.
export const whenKnown = (allow) => (user, params) => !grantsKnown(user) || allow(user, params);

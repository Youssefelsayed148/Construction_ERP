import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import FormField from '../components/common/FormField';
import { useLocale } from '../hooks/useLocale';
import { authApi, authService } from '../services/api';
import { useAuth } from '../store';

const MIN_LENGTH = 12; // backend services/passwords.js MIN_LENGTH
const EMPTY = { current: '', next: '', confirm: '' };

// Own password, for every role. After an administrator's reset this is the only screen the account can use.
export default function ChangePassword() {
  const { t } = useLocale();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const user = authService.getCurrentUser();
  const forced = Boolean(user?.must_change_password);
  const [values, setValues] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const change = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setSaved(false);
    if (values.next.length < MIN_LENGTH) { setError(t('auth.password.tooShort', { min: MIN_LENGTH })); return; }
    if (values.next !== values.confirm) { setError(t('auth.password.mismatch')); return; }
    setSaving(true); setError('');
    try {
      const response = await authApi.changePassword(values.current, values.next);
      // The change ends every other session; this one continues with the token in the answer.
      const updated = { ...user, must_change_password: false };
      authService.setSession(response.data.token, updated);
      setUser(updated);
      setValues(EMPTY);
      if (forced) navigate('/', { replace: true }); else setSaved(true);
    } catch (failure) {
      setError(t(failure.translationKey || 'errors.requestFailed', failure.params));
    } finally { setSaving(false); }
  };

  return (
    <div className="page-container">
      <h1>{t('auth.password.title')}</h1>
      {forced && <p className="alert alert-warning" role="note">{t('auth.password.forcedNotice')}</p>}
      {saved && <p className="alert alert-success" role="status">{t('auth.password.saved')}</p>}
      <form className="card" onSubmit={submit} style={{ maxWidth: '480px' }}>
        <FormField id="password-current" type="password" dir="ltr" autoComplete="current-password" required
          label={t(forced ? 'auth.password.temporary' : 'auth.password.current')} value={values.current} onChange={change('current')} />
        <FormField id="password-new" type="password" dir="ltr" autoComplete="new-password" required
          label={t('auth.password.new')} hint={t('auth.password.hint', { min: MIN_LENGTH })} value={values.next} onChange={change('next')} />
        <FormField id="password-confirm" type="password" dir="ltr" autoComplete="new-password" required
          label={t('auth.password.confirm')} value={values.confirm} onChange={change('confirm')} />
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <button type="submit" className="btn btn-primary" disabled={saving || !values.current || !values.next || !values.confirm}>
          {t(saving ? 'common.loading' : 'auth.password.submit')}
        </button>
      </form>
    </div>
  );
}

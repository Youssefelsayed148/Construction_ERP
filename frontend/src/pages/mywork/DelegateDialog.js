import React, { useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { translateEnum } from '../../i18n/enums';
import { errorMessage } from '../../utils/errorMessage';
import FormField from '../../components/common/FormField';
import RecordSelect from '../../components/project/RecordSelect';
import { sendJson } from './api';

export default function DelegateDialog({ item, title, user, source, onDone, onCancel }) {
  const { t } = useLocale();
  const L = (key, values) => t(`actions.myActions.${key}`, values);
  const [to, setTo] = useState('');
  const [names, setNames] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = async (offset) => {
    const page = await source(offset);
    setNames((current) => ({ ...current, ...Object.fromEntries((page.data || []).map((person) => [person.id, person.name])) }));
    return page;
  };
  const submit = async (event) => {
    event.preventDefault();
    if (busy || !to) return;
    setBusy(true); setError(null);
    try {
      await sendJson(`/actions/${item.id}/delegate`, 'POST', { to_user_id: Number(to), ...(note.trim() ? { comment: note.trim() } : {}) });
      onDone(names[to] || `#${to}`);
    } catch (e) { setError(e); setBusy(false); }
  };

  return (
    <div className="modal-overlay">
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="delegate-title" onSubmit={submit}>
        <div className="modal-header"><h2 className="modal-title" id="delegate-title">{L('delegateTitle')}</h2></div>
        <div className="modal-body">
          <p><bdi>{title}</bdi></p>
          <RecordSelect id="delegate-to" label={L('delegateTo')} required value={to} onChange={setTo} load={load}
            keep={(person) => Number(person.id) !== Number(user?.id)}
            labelOf={(person) => [person.name, person.role && translateEnum(t, 'role', person.role)].filter(Boolean).join(' - ')} />
          <FormField id="delegate-note" label={L('delegateNote')} as="textarea" rows={3} maxLength={1000} dir="auto" value={note} disabled={busy} onChange={(event) => setNote(event.target.value)} />
          <p className="form-hint">{L('delegateHint')}</p>
          {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !to} aria-busy={busy || undefined}>{L('delegate')}</button>
        </div>
      </form>
    </div>
  );
}

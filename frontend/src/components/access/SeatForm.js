import React, { useCallback, useEffect, useMemo, useState } from 'react';
import FormField from '../common/FormField';
import { ErrorState, LoadingState } from '../common/States';
import { projectApi } from '../project/projectApi';
import { LookupField } from '../../pages/admin/AdminFields';
import { useLocale } from '../../hooks/useLocale';
import { translateEnum } from '../../i18n/enums';
import { apiUrl } from '../../services/apiClient';
import { can, mayLoad } from '../../utils/access';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import { portalFamilyOf } from '../../utils/portalFamily';
import { CANONICAL_ROLES, PRIVILEGED_ROLES, isTopRole } from '../../utils/roles';

// Gives one person a role on one project. `project` or `person` is fixed by the screen that opens the form; the other is
// chosen here. The API decides every rule again (services/teamService.js).
export default function SeatForm({ user, projectId = null, person = null, onSaved, onClose }) {
  const { t, locale } = useLocale();
  const top = isTopRole(user?.role);
  const [people, setPeople] = useState(null);
  const [organizations, setOrganizations] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [values, setValues] = useState({ project_id: projectId || '', user_id: person?.id || '', role_key: person?.role || '', organization_id: '', expires_at: '', limit: true });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (name, value) => { setError(null); setValues((previous) => ({ ...previous, [name]: value })); };

  const scope = values.project_id;
  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const rows = scope ? (await projectApi(apiUrl(`/organizations/team/candidates?project_id=${Number(scope)}`))).data || [] : [];
      setPeople(rows);
    } catch (e) { setLoadError(e); }
  }, [scope]);
  useEffect(() => { load(); }, [load]);

  const chosen = (people || []).find((row) => String(row.id) === String(values.user_id)) || null;
  const accountRole = chosen?.role || person?.role;
  const family = portalFamilyOf(accountRole);
  // Someone who may link an account to its organization chooses from all of that kind; others from the account's own.
  const mayLink = top || can(user, 'organizations', 'edit');
  useEffect(() => {
    if (!family || !mayLink || !mayLoad(user, 'organizations')) { setOrganizations(null); return undefined; }
    let live = true;
    projectApi(apiUrl('/organizations?limit=500'))
      .then((body) => { if (live) setOrganizations((body.data || []).filter((org) => org.org_type === family && org.status !== 'inactive')); })
      .catch((e) => { if (live) setLoadError(e); });
    return () => { live = false; };
  }, [family, mayLink, user]);
  const organizationChoices = useMemo(() => (mayLink && organizations ? organizations : chosen?.organizations || []), [mayLink, organizations, chosen]);
  useEffect(() => {
    if (family && !values.organization_id && chosen?.organizations?.length === 1) setValues((previous) => ({ ...previous, organization_id: String(chosen.organizations[0].id) }));
  }, [family, chosen, values.organization_id]);

  const roles = [...new Set([accountRole, ...CANONICAL_ROLES])]
    .filter((role) => role && portalFamilyOf(role) === family && (top || !PRIVILEGED_ROLES.includes(role)));
  const offerLimit = top && chosen?.all_projects && !family && !isTopRole(accountRole);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(null);
    try {
      await projectApi(apiUrl('/organizations/team'), {
        method: 'POST',
        body: JSON.stringify({
          project_id: Number(values.project_id), user_id: Number(values.user_id), role_key: values.role_key,
          organization_id: family && values.organization_id ? Number(values.organization_id) : null,
          expires_at: values.expires_at || null,
          ...(offerLimit && values.limit ? { limit_to_projects: true } : {}),
        }),
      });
      await onSaved();
    } catch (e) { setError(e); setSaving(false); }
  };

  const own = Number(values.user_id) === Number(user?.id) && !top;
  return (
    <form className="access-form" onSubmit={submit}>
      {!projectId && <LookupField id="access-project" label={t('projects.access.project')} required source="project" user={user} value={values.project_id} onChange={(value) => set('project_id', value)} />}
      {!person && (people === null && !loadError ? <LoadingState /> : (
        <FormField id="access-user" as="select" label={t('projects.access.person')} required value={values.user_id}
          onChange={(event) => {
            const next = (people || []).find((row) => String(row.id) === event.target.value);
            setError(null);
            setValues((previous) => ({ ...previous, user_id: event.target.value, organization_id: '', role_key: next && (top || !PRIVILEGED_ROLES.includes(next.role)) ? next.role : '' }));
          }}>
          <>
            <option key="empty" value="">{t('common.select')}</option>
            {(people || []).map((row) => <option key={row.id} value={row.id}>{`${row.name} — ${translateEnum(t, 'role', row.role)}`}</option>)}
          </>
        </FormField>
      ))}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={load} />}
      {accountRole && (
        <FormField id="access-role" as="select" label={t('projects.access.role')} required value={values.role_key} onChange={(event) => set('role_key', event.target.value)}>
          <>
            <option key="empty" value="">{t('common.select')}</option>
            {roles.map((role) => <option key={role} value={role}>{translateEnum(t, 'role', role)}</option>)}
          </>
        </FormField>
      )}
      {family && (
        <FormField id="access-organization" as="select" label={t('projects.access.organization')} required value={values.organization_id}
          hint={organizationChoices.length ? t('projects.access.organizationHint') : t(mayLink ? 'projects.access.noOrganizations' : 'projects.access.notLinked')}
          onChange={(event) => set('organization_id', event.target.value)}>
          <>
            <option key="empty" value="">{t('common.select')}</option>
            {organizationChoices.map((org) => <option key={org.id} value={org.id}>{localizedName(org, locale)}</option>)}
          </>
        </FormField>
      )}
      {accountRole && <FormField id="access-expires" type="date" label={t('projects.access.expires')} hint={t('projects.access.expiresHint')} value={values.expires_at} onChange={(event) => set('expires_at', event.target.value)} />}
      {chosen?.all_projects && !offerLimit && <p className="form-hint">{t('projects.access.alreadyAll')}</p>}
      {offerLimit && (
        <label className="access-check">
          <input type="checkbox" checked={values.limit} onChange={(event) => set('limit', event.target.checked)} />
          <span>{t('projects.access.limit')}<small className="form-hint">{t('projects.access.limitHint')}</small></span>
        </label>
      )}
      {own && <p className="form-error" role="alert">{t('projects.access.notYourself')}</p>}
      {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
        <button type="submit" className="btn btn-primary" disabled={saving || own || !values.project_id || !values.user_id || !values.role_key || (Boolean(family) && !values.organization_id)}>{saving ? t('common.loading') : t('projects.access.give')}</button>
      </div>
    </form>
  );
}

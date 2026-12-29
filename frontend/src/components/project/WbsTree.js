import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { apiUrl } from '../../services/apiClient';
import { errorMessage } from '../../utils/errorMessage';
import { formatNumber, localizedName } from '../../utils/formatters';
import { projectCan } from '../../utils/projectActions';
import ConfirmDialog from '../common/ConfirmDialog';
import FormActions from '../common/FormActions';
import FormField from '../common/FormField';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import { projectApi } from './projectApi';

// The work breakdown structure: how the work of the project is divided, level by level.
export default function WbsTree({ projectId }) {
  const { t, locale } = useLocale();
  const can = projectCan(projectId);
  const mayAdd = can('POST /projects/:id/wbs');
  const mayEdit = can('PUT /projects/:id/wbs/:nodeId');
  const mayDelete = can('DELETE /projects/:id/wbs/:nodeId');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(null); // { parent } for a new part, { node } for an edited one
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try { setRows((await projectApi(apiUrl(`/projects/${projectId}/wbs`))).data || []); } catch (failure) { setError(failure); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const open = (value) => { setNotice(''); setDeleteError(null); setForm(value); };
  const nameOf = (node) => localizedName(node, locale);
  const remove = async () => {
    const node = deleting;
    setDeleting(null); setBusy(true); setDeleteError(null); setNotice('');
    try {
      await projectApi(apiUrl(`/projects/${projectId}/wbs/${node.id}`), { method: 'DELETE' });
      setNotice(t('schedule.wbs.deleted'));
      await load();
    } catch (failure) { setDeleteError(failure); } finally { setBusy(false); }
  };

  const formFor = (value) => <NodeForm key={value.node ? `edit-${value.node.id}` : `add-${value.parent?.id || 0}`} projectId={projectId} {...value} parentName={value.parent && nameOf(value.parent)}
    onCancel={() => setForm(null)} onSaved={async () => { setForm(null); setNotice(t('schedule.wbs.saved')); await load(); }} />;

  const childrenOf = (id) => (rows || []).filter((row) => (row.parent_id ?? null) === id);
  const branch = (nodes) => <ul className="wbs-tree">{nodes.map((node) => {
    const children = childrenOf(node.id);
    const inUse = children.length > 0 || node.work_package_count > 0;
    return (
      <li key={node.id} data-item-id={node.id}>
        <div className="wbs-node">
          <span className="wbs-name"><bdi><strong>{node.code}</strong></bdi> <bdi>{nameOf(node)}</bdi>
            {node.work_package_count > 0 && <> <span className="badge">{t('schedule.wbs.packages', { total: formatNumber(node.work_package_count) })}</span></>}</span>
          <span className="wbs-actions">
            {mayAdd && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => open({ parent: node })}><Plus size={14} aria-hidden="true" /> {t('schedule.wbs.addBelow')}</button>}
            {mayEdit && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => open({ node })}><Pencil size={14} aria-hidden="true" /> {t('common.edit')}</button>}
            {mayDelete && <button type="button" className="btn btn-sm btn-danger" disabled={busy || inUse} title={inUse ? t('errors.wbs_node_in_use') : undefined} onClick={() => setDeleting(node)}><Trash2 size={14} aria-hidden="true" /> {t('common.delete')}</button>}
          </span>
        </div>
        {(form?.node?.id === node.id || form?.parent?.id === node.id) && formFor(form)}
        {children.length > 0 && branch(children)}
      </li>
    );
  })}</ul>;

  return (
    <section className="card" aria-labelledby="wbs-title">
      <div className="card-header">
        <h3 className="card-title" id="wbs-title">{t('schedule.wbs.title')}</h3>
        {mayAdd && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => open({ parent: null })}><Plus size={16} aria-hidden="true" /> {t('schedule.wbs.add')}</button>}
      </div>
      <p className="form-hint">{t('schedule.wbs.help')}{mayDelete && <> {t('schedule.wbs.deleteHelp')}</>}</p>
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {deleteError && <p className="alert alert-danger" role="alert">{errorMessage(deleteError, t)}</p>}
      {form && !form.node && !form.parent && formFor(form)}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={load} />}
      {!rows && !error && <LoadingState />}
      {rows && !rows.length && !error && <EmptyState message={t('schedule.wbs.noParts')} />}
      {rows?.length > 0 && branch(childrenOf(null))}
      <ConfirmDialog open={Boolean(deleting)} destructive title={t('schedule.wbs.deleteTitle')} confirmLabel={t('common.delete')}
        message={deleting ? t('schedule.wbs.deleteMessage', { name: `${deleting.code} ${nameOf(deleting)}` }) : ''} onConfirm={remove} onCancel={() => setDeleting(null)} />
    </section>
  );
}

function NodeForm({ projectId, parent, node, parentName, onCancel, onSaved }) {
  const { t } = useLocale();
  const [nameless, setNameless] = useState(false);
  const { values, errors, submitError, saving, change, submit } = useManagedForm({
    // An older part can have only one name, without a language.
    initialValues: { code: node?.code || '', name_en: node?.name_en || (node && !node.name_ar ? node.name : ''), name_ar: node?.name_ar || '', sort_order: String(node?.sort_order ?? 0) },
    rules: { code: { required: true, maxLength: 50 }, name_en: { maxLength: 255 }, name_ar: { maxLength: 255 }, sort_order: { pattern: /^\d{1,6}$/ } },
    onSubmit: async (form) => {
      const names = { name_en: form.name_en.trim(), name_ar: form.name_ar.trim() };
      setNameless(!names.name_en && !names.name_ar);
      if (!names.name_en && !names.name_ar) return;
      const body = JSON.stringify({ code: form.code.trim(), name: names.name_en || names.name_ar, ...names, sort_order: Number(form.sort_order || 0), ...(node ? {} : { parent_id: parent?.id ?? null }) });
      if (node) await projectApi(apiUrl(`/projects/${projectId}/wbs/${node.id}`), { method: 'PUT', body });
      else await projectApi(apiUrl(`/projects/${projectId}/wbs`), { method: 'POST', body });
      await onSaved();
    },
  });
  const field = (name) => ({ id: `wbs-${name}`, value: values[name], error: errors[name], onChange: (event) => { setNameless(false); change(name, event.target.value); } });
  return (
    <form className="card" onSubmit={submit} noValidate>
      <h4>{node ? t('schedule.wbs.edit') : parent ? t('schedule.wbs.addUnder', { name: `${parent.code} ${parentName}` }) : t('schedule.wbs.add')}</h4>
      <div className="responsive-grid responsive-grid--two" style={{ columnGap: 12 }}>
        <FormField label={t('common.code')} required maxLength={50} hint={t('schedule.wbs.codeHint')} {...field('code')} />
        <FormField type="number" min="0" step="1" label={t('schedule.wbs.order')} hint={t('schedule.wbs.orderHint')} {...field('sort_order')} />
        <FormField label={t('projects.calendar.nameEn')} maxLength={255} dir="ltr" {...field('name_en')} />
        <FormField label={t('projects.calendar.nameAr')} maxLength={255} dir="rtl" {...field('name_ar')} />
      </div>
      {nameless && <p className="form-error" role="alert">{t('schedule.wbs.oneName')}</p>}
      <FormActions saving={saving} error={submitError} onCancel={onCancel} />
    </form>
  );
}

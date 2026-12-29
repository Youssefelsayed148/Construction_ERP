import React from 'react';
import { useLocale } from '../hooks/useLocale';
import { useManagedForm } from '../hooks/useManagedForm';
import FormField from '../components/common/FormField';
import FormActions from '../components/common/FormActions';
import { translateEnum } from '../i18n/enums';
import { localizedName } from '../utils/formatters';
import { branchIds, orderedTree, pickable } from '../utils/locationTree';

export const LOCATION_TYPES = ['site', 'zone', 'building', 'block', 'wing', 'floor', 'area', 'room'];
// Codes the server looks up; it refuses to rename, move, close or delete them.
export const isSystemLocation = (location) => ['ROOT', 'UNASSIGNED'].includes(location?.code);
const RULES = { location_type_code: { required: true }, code: { required: true, maxLength: 50 }, name_en: { required: true, maxLength: 255 }, name_ar: { maxLength: 255 } };

// Add a place (location is null, parentId may be given) or edit one. onSubmit gets the body of the request.
export default function LocationForm({ location, parentId, locations, onSubmit, onClose }) {
  const { t, locale } = useLocale();
  const system = isSystemLocation(location);
  const { values, errors, submitError, saving, change, submit } = useManagedForm({
    initialValues: {
      location_type_code: location ? location.location_type_code || '' : (parentId ? 'floor' : 'building'),
      parent_id: String((location ? location.parent_id : parentId) || ''), code: location?.code || '',
      name_en: location ? location.name_en || location.name || '' : '', name_ar: location?.name_ar || '', sort_order: String(location?.sort_order ?? 0),
    },
    rules: RULES,
    onSubmit: (form) => {
      const body = { name: form.name_en.trim(), name_en: form.name_en.trim(), name_ar: form.name_ar.trim(), sort_order: Number(form.sort_order) || 0 };
      if (!system) Object.assign(body, { code: form.code.trim(), parent_id: form.parent_id ? Number(form.parent_id) : null });
      // A type this form does not offer (a unit, a road section) is kept as it is.
      if (!system && form.location_type_code !== location?.location_type_code) body.location_type_code = form.location_type_code;
      return onSubmit(body);
    },
  });
  const field = (name) => ({ id: `location-${name}`, label: t(`locations.fields.${name}`), value: values[name], error: errors[name], onChange: (event) => change(name, event.target.value) });
  const below = location ? branchIds(locations, location.id) : new Set();
  const parents = orderedTree(pickable(locations, values.parent_id)).filter((row) => !below.has(row.id) && row.code !== 'UNASSIGNED');
  const types = location?.location_type_code && !LOCATION_TYPES.includes(location.location_type_code) ? [location.location_type_code, ...LOCATION_TYPES] : LOCATION_TYPES;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header"><h2 className="modal-title">{t(location ? 'locations.editTitle' : 'locations.addTitle')}</h2></div>
        <form onSubmit={submit} noValidate>
          <div className="modal-body">
            <FormField {...field('location_type_code')} as="select" required disabled={system}>
              {values.location_type_code === '' && <option value="">{t('common.select')}</option>}
              {types.map((type) => <option key={type} value={type}>{translateEnum(t, 'locationType', type)}</option>)}
            </FormField>
            <FormField {...field('parent_id')} as="select" disabled={system}>
              <option value="">{t('locations.noParent')}</option>
              {parents.map((row) => <option key={row.id} value={row.id}>{`${'\u00a0\u00a0'.repeat(row.depth)}${localizedName(row, locale)} (${row.code || row.id})`}</option>)}
            </FormField>
            <FormField {...field('code')} required disabled={system} hint={t(system ? 'locations.systemHint' : 'locations.codeHint')} />
            <FormField {...field('name_en')} required />
            <FormField {...field('name_ar')} dir="rtl" />
            <FormField {...field('sort_order')} type="number" step="1" hint={t('locations.orderHint')} />
          </div>
          <div className="modal-footer" style={{ display: 'block' }}><FormActions saving={saving} error={submitError} onCancel={onClose} /></div>
        </form>
      </div>
    </div>
  );
}

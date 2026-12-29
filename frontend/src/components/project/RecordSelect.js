import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { errorMessage } from '../../utils/errorMessage';
import FormField from '../common/FormField';

// Another record of the project, chosen by name instead of typing its number. `load(offset)` returns one page of the
// API list ({ data, totalCount }); every page is read, so an older record can still be chosen.
export default function RecordSelect({ id, label, value, onChange, load, labelOf, keep = () => true, ...field }) {
  const { t, locale } = useLocale();
  const [state, setState] = useState({ rows: null, error: null });
  const source = useRef(load);
  source.current = load;
  const live = useRef(true);
  const read = useCallback(async () => {
    setState({ rows: null, error: null });
    try {
      let rows = [];
      for (;;) {
        const page = await source.current(rows.length);
        const added = page.data || [];
        rows = [...rows, ...added];
        if (!added.length || page.totalCount == null || rows.length >= page.totalCount) break;
      }
      if (live.current) setState({ rows, error: null });
    } catch (error) { if (live.current) setState({ rows: [], error }); }
  }, []);
  useEffect(() => { live.current = true; read(); return () => { live.current = false; }; }, [read]);
  const { error } = state;
  const rows = state.rows && state.rows.filter(keep);
  return (
    <div>
      <FormField {...field} id={id} label={label} as="select" value={value} disabled={!rows || Boolean(error)} onChange={(event) => onChange(event.target.value)}
        hint={!rows ? t('common.loading') : !error && !rows.length ? t('common.states.empty') : undefined}>
        <>
          <option key="empty" value="">{t('common.select')}</option>
          {(rows || []).map((row) => <option key={row.id} value={row.id}>{labelOf(row, locale) || `#${row.id}`}</option>)}
        </>
      </FormField>
      {error && <p className="form-error" role="status">{errorMessage(error, t)} <button type="button" className="btn btn-sm" onClick={read}>{t('common.states.retry')}</button></p>}
    </div>
  );
}

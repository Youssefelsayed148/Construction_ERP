import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { apiUrl } from '../../services/apiClient';
import { projectCan } from '../../utils/projectActions';
import { errorMessage } from '../../utils/errorMessage';
import { formatCurrency, localizedName } from '../../utils/formatters';
import { translateStatus } from '../../i18n/enums';
import { BackIcon, EmptyState, ErrorState, LoadingState } from '../common/States';
import ContractParties from './ContractParties';
import SubcontractCertificates from './SubcontractCertificates';
import { projectApi } from './projectApi';

const partyOf = (row) => (row.kind === 'sub' ? localizedName(row, undefined, 'sub_name') : row.title);
const valueOf = (row) => (row.kind === 'sub' ? row.contract_value : row.revised_value ?? row.original_value);

// Client contracts and subcontracts of a project; opening one shows its parties and, for a subcontract, its payments.
export default function ProjectContracts({ projectId }) {
  const { t } = useLocale();
  const [rows, setRows] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [opened, setOpened] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    const can = projectCan(projectId);
    try {
      const lists = await Promise.all([
        can('GET /commercial/contracts/:projectId') ? projectApi(apiUrl(`/commercial/contracts/${projectId}?limit=500`)) : null,
        can('GET /subcontractors/contracts/:projectId') ? projectApi(apiUrl(`/subcontractors/contracts/${projectId}?limit=500`)) : null,
      ]);
      setRows(['client', 'sub'].flatMap((kind, index) => (lists[index]?.data || []).map((row) => ({ ...row, kind, key: `${kind}:${row.id}` }))));
    } catch (error) { setLoadError(error); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  if (opened) {
    return (
      <section aria-labelledby="contract-title">
        <div className="project-page-actions">
          <button type="button" className="btn" onClick={() => setOpened(null)}><BackIcon size={16} /> {t('commercial.contracts.back')}</button>
        </div>
        <h2 id="contract-title"><bdi>{opened.contract_number}</bdi>{partyOf(opened) && <> · <bdi>{partyOf(opened)}</bdi></>}</h2>
        <p>{t(`commercial.contracts.kinds.${opened.kind}`)} · {formatCurrency(valueOf(opened))} · {translateStatus(t, opened.status)}</p>
        {opened.kind === 'sub' && <SubcontractCertificates projectId={projectId} contract={opened} />}
        {projectCan(projectId)('GET /commercial/contracts/:contractId/parties') && <ContractParties projectId={projectId} contract={opened} />}
      </section>
    );
  }

  const label = (key) => t(`commercial.contracts.fields.${key}`);
  return (
    <section aria-label={t('commercial.contracts.title')}>
      <div className="project-page-actions">
        <button type="button" className="btn" onClick={load}><RefreshCw size={16} aria-hidden="true" /> {t('projects.operations.refresh')}</button>
      </div>
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={load} />}
      {!rows && !loadError && <LoadingState />}
      {rows && !rows.length && !loadError && <EmptyState message={t('commercial.contracts.empty')} />}
      {rows?.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
        <thead><tr role="row">
          {['number', 'kind', 'party', 'value', 'status'].map((key) => <th key={key} role="columnheader">{label(key)}</th>)}
          <th role="columnheader">{t('common.actions')}</th>
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.key} role="row">
          <td role="cell" className="cell-title"><bdi>{row.contract_number}</bdi></td>
          <td role="cell" data-label={label('kind')}>{t(`commercial.contracts.kinds.${row.kind}`)}</td>
          <td role="cell" data-label={label('party')}><bdi>{partyOf(row) || '\u2014'}</bdi></td>
          <td role="cell" data-label={label('value')}>{formatCurrency(valueOf(row))}</td>
          <td role="cell" data-label={label('status')}>{translateStatus(t, row.status)}</td>
          <td role="cell" className="cell-actions"><button type="button" className="btn btn-sm" onClick={() => setOpened(row)}>{t('commercial.contracts.open')}<span className="sr-only"> {row.contract_number}</span></button></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  );
}

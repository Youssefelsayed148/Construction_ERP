import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Plus, Warehouse } from 'lucide-react';
import { useLocale } from '../hooks/useLocale';
import useUrlTab from '../hooks/useUrlTab';
import { useSessionUser } from '../store/AuthContext';
import { mayLoad } from '../utils/access';
import { localizedName } from '../utils/formatters';
import ConfirmDialog from '../components/common/ConfirmDialog';
import TabBar from '../components/common/TabBar';
import { useSideList } from './company/shared';
import TransferForm from './stock/TransferForm';
import TransferList from './stock/TransferList';
import WarehouseForm from './stock/WarehouseForm';
import { WarehouseList, WarehouseStock, mayDoWarehouse } from './stock/WarehouseList';
import '../styles/stock.css';

const TABS = ['warehouses', 'transfers'];
const ICONS = { warehouses: Warehouse, transfers: ArrowLeftRight };

// The warehouses of the company and its projects, and the stock moved between them.
export default function Warehouses() {
  const { t, locale } = useLocale();
  const user = useSessionUser();
  const [params, setParams] = useSearchParams();
  const [tab] = useUrlTab(TABS, 'warehouses');
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState('');
  const [leaving, setLeaving] = useState(null);
  const dirty = useRef(false);
  const onDirty = useCallback((value) => { dirty.current = value; }, []);

  const mayCreate = mayDoWarehouse(user, 'manage');
  const creating = params.get('new') === '1' && mayCreate;
  const item = tab === 'warehouses' && /^\d+$/.test(params.get('item') || '') ? params.get('item') : '';
  const projectId = /^\d+$/.test(params.get('project_id') || '') ? params.get('project_id') : '';
  const { rows: projects, error: projectsError } = useSideList('/projects?limit=1000&offset=0', mayLoad(user, 'projects'));
  const { rows: warehouses, error: warehousesError } = useSideList('/warehouses?limit=1000&offset=0', creating && tab === 'transfers');

  useEffect(() => {
    const warn = (event) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const go = (values, message = '') => {
    dirty.current = false; setLeaving(null); setEditing(null); setNotice(message);
    const next = new URLSearchParams({ tab, ...(projectId ? { project_id: projectId } : {}) });
    Object.entries(values).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
    setParams(next);
  };
  // Typed values are not thrown away without asking.
  const leave = (values) => { if (dirty.current) setLeaving(values); else go(values); };
  const saved = (row) => go({}, t('inventory.warehouses.saved', { name: localizedName(row, locale) }));

  const form = creating || editing;
  return (
    <div className="page-container stock-page">
      <div className="page-header">
        <div>
          <h1>{t('inventory.warehouses.title')}</h1>
          <p className="stock-hint">{t('inventory.warehouses.description')}</p>
        </div>
        {mayCreate && !form && !item && <button type="button" className="btn btn-primary" onClick={() => go({ new: '1' })}><Plus size={16} aria-hidden="true" /> {t(`inventory.${tab}.add`)}</button>}
      </div>
      <TabBar label={t('inventory.warehouses.title')} active={tab} onSelect={(next) => leave({ tab: next })} items={TABS.map((key) => ({ key, icon: ICONS[key], label: t(`inventory.${key}.tab`) }))} />
      {tab === 'transfers' ? (creating
        ? <TransferForm user={user} warehouses={warehouses} warehousesError={warehousesError} onDirty={onDirty} onCancel={() => go({})} onSaved={(row) => go({}, t('inventory.transfers.saved', { number: row.id }))} />
        : <TransferList user={user} notice={notice} onNotice={setNotice} />
      ) : (<>
        {notice && !form && <div className="alert alert-success" role="status">{notice}</div>}
        {form ? <WarehouseForm key={editing?.id || 'new'} warehouse={editing} user={user} projects={projects} projectsError={projectsError} onDirty={onDirty} onCancel={() => go({})} onSaved={saved} />
          : item ? <WarehouseStock key={item} id={item} user={user} projects={projects} onBack={() => go({})} />
            : <WarehouseList user={user} projects={projects} projectId={projectId} onProject={(id) => go({ project_id: id })} onOpen={(id) => go({ item: String(id) })} onEdit={(row) => { setNotice(''); setEditing(row); }} />}
      </>)}
      <ConfirmDialog open={Boolean(leaving)} message={t('common.dialogs.unsavedChanges')} confirmLabel={t('inventory.documents.leave')} destructive onConfirm={() => go(leaving)} onCancel={() => setLeaving(null)} />
    </div>
  );
}

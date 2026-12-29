import React from 'react';
import { Building2, Landmark, Network } from 'lucide-react';
import TabBar from '../components/common/TabBar';
import { useLocale } from '../hooks/useLocale';
import useUrlTab from '../hooks/useUrlTab';
import { useSessionUser } from '../store/AuthContext';
import BankAccounts from './company/BankAccounts';
import CompanyProfile from './company/CompanyProfile';
import Departments from './company/Departments';

const TABS = { profile: [Building2, CompanyProfile], departments: [Network, Departments], banks: [Landmark, BankAccounts] };

export default function CompanyRecords() {
  const { t } = useLocale();
  const user = useSessionUser();
  const [tab, setTab] = useUrlTab(Object.keys(TABS), 'profile');
  const Section = TABS[tab][1];
  return (
    <div className="page-container">
      <div className="page-header"><div>
        <h1>{t('admin.company.title')}</h1>
        <p className="form-hint">{t('admin.company.description')}</p>
      </div></div>
      <TabBar label={t('admin.company.title')} active={tab} onSelect={setTab} items={Object.entries(TABS).map(([key, [icon]]) => ({ key, icon, label: t(`admin.company.tabs.${key}`) }))} />
      <Section user={user} />
    </div>
  );
}

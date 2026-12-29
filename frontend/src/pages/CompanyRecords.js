import React from 'react';
import { Building2, Landmark, Network } from 'lucide-react';
import TabBar from '../components/common/TabBar';
import { useLocale } from '../hooks/useLocale';
import useUrlTab from '../hooks/useUrlTab';
import { mayLoad } from '../utils/access';
import { useSessionUser } from '../store/AuthContext';
import BankAccounts from './company/BankAccounts';
import CompanyProfile from './company/CompanyProfile';
import Departments from './company/Departments';

const TABS = { profile: [Building2, CompanyProfile, 'view'], departments: [Network, Departments, 'view'], banks: [Landmark, BankAccounts, 'view_bank_accounts'] };

export default function CompanyRecords() {
  const { t } = useLocale();
  const user = useSessionUser();
  const open = Object.keys(TABS).filter((key) => mayLoad(user, 'organizations', TABS[key][2]));
  const [tab, setTab] = useUrlTab(open, open[0]);
  const Section = TABS[tab][1];
  return (
    <div className="page-container">
      <div className="page-header"><div>
        <h1>{t('admin.company.title')}</h1>
        <p className="form-hint">{t('admin.company.description')}</p>
      </div></div>
      <TabBar label={t('admin.company.title')} active={tab} onSelect={setTab} items={open.map((key) => ({ key, icon: TABS[key][0], label: t(`admin.company.tabs.${key}`) }))} />
      <Section user={user} />
    </div>
  );
}

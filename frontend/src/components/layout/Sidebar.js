import { portalFamilyOf } from '../../utils/portalFamily';
import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../store';
import { authService } from '../../services/api';
import { useLocale } from '../../hooks/useLocale';
import { translateRole } from '../../i18n/enums';
import { isMenuItemVisible } from '../../utils/access';
import { permittedAdminAreas } from '../../pages/AdminWorkspace';
import { otherLocale, LOCALE_BADGE } from '../../i18n/config';
import { LayoutDashboard, Briefcase, Users, Package, Truck, Wrench, Shield, DollarSign, Receipt, ClipboardList, ListChecks, PackageCheck, KeyRound, LogOut, Globe, HardHat, Bot, Settings as SettingsIcon, Warehouse, Bell, TrendingUp, Wallet } from 'lucide-react';

// Labels are catalog keys (navigation.items.*), never literal text. App.js guards each page with the same item.
export const mainMenuItems = [
  { path: '/dashboard', icon: LayoutDashboard, labelKey: 'dashboard', module: 'dashboard' },
  { path: '/projects', icon: Briefcase, labelKey: 'projects', module: 'projects' },
  { path: '/inventory', icon: Package, labelKey: 'inventory', module: 'inventory', openWith: ['items', 'view'] },
  { path: '/deliveries', icon: PackageCheck, labelKey: 'deliveries', module: 'procurement', action: 'receive' },
  { path: '/reservations', icon: Warehouse, labelKey: 'reservations', module: 'warehouses' },
  { path: '/procurement/comparison', icon: ClipboardList, labelKey: 'procurementComparison', module: 'procurement', action: 'see_supplier_value' },
  { path: '/clients', icon: Users, labelKey: 'clients', module: 'clients' },
  { path: '/suppliers', icon: Truck, labelKey: 'suppliers', module: 'suppliers' },
  { path: '/assets', icon: Wrench, labelKey: 'assets', module: 'assets' },
  { path: '/hr', icon: Users, labelKey: 'hr', module: 'hr', end: true },
  { path: '/hr/payroll', icon: Wallet, labelKey: 'payroll', module: 'payroll' },
  { path: '/expenses', icon: DollarSign, labelKey: 'expenses', module: 'expenses' },
  { path: '/invoices', icon: Receipt, labelKey: 'invoices', module: 'invoices' },
  { path: '/cash-flow', icon: TrendingUp, labelKey: 'cashFlow', module: 'finance-ledger' },
  { path: '/legal', icon: Shield, labelKey: 'legal', module: 'legal' },
  { path: '/approvals', icon: ClipboardList, labelKey: 'approvals', module: 'approvals' },
  { path: '/my-actions', icon: ListChecks, labelKey: 'myActions', module: 'actions' },
  { path: '/notification-preferences', icon: Bell, labelKey: 'notificationPreferences', module: 'notifications' },
  // Settings is the ledger account mapping, which the API limits to the company authorities.
  { path: '/settings', icon: SettingsIcon, labelKey: 'settings', module: 'finance-ledger', topRole: true },
  { path: '/admin', icon: SettingsIcon, labelKey: 'adminWorkspaces', when: (user) => permittedAdminAreas(user).length > 0 },
  { path: '/agent-activity', icon: Bot, labelKey: 'agentActivity', module: 'agent', topRole: true },
];

const portalMenuItems = {
  consultant: [{ path: '/consultant-portal', icon: ClipboardList, labelKey: 'portals.consultant', module: 'consultant', action: 'view' }],
  client: [{ path: '/client-portal', icon: Briefcase, labelKey: 'portals.client', module: 'client-portal', action: 'view' }],
  subcontractor: [{ path: '/subcontractor-portal', icon: HardHat, labelKey: 'portals.subcontractor', module: 'portal', action: 'view' }],
  supplier: [{ path: '/supplier-portal', icon: Truck, labelKey: 'portals.supplier', module: 'portal', action: 'view' }],
};

// The canonical external roles of migration 0031 are project-bound mirrors of the four legacy alias roles
// (utils/portalFamily.js), so each one gets the portal menu of its alias family. Role-authoritative: the backend
// policy (migration 0072 grants the same portal modules) remains the enforcement point for every portal API.

const labelFor = (t, item) => t(item.labelKey.startsWith('portals.') ? `navigation.${item.labelKey}` : `navigation.items.${item.labelKey}`);

function Sidebar({ mobileOpen = false, onNavigate }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const { t, setLocale, locale } = useLocale();
  const user = authService.getCurrentUser();
  const portalFamily = portalFamilyOf(user?.role);
  const portalMenu = portalFamily ? portalMenuItems[portalFamily] : null;
  // External roles get their portal menu verbatim; every other session keeps the grant-filtered menu.
  const menuItems = portalMenu || mainMenuItems.filter((item) => isMenuItemVisible(user, item));

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const toggleLocale = () => {
    setLocale(otherLocale(locale));
  };

  return (
    <aside className={`sidebar${mobileOpen ? ' mobile-open' : ''}`}>
      <div className="sidebar-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <HardHat size={28} style={{ color: 'var(--color-accent)' }} aria-hidden="true" />
          <span className="sidebar-brand">{t('common.appShortName')}</span>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label={t('navigation.aria.mainNavigation')}>
        {menuItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.end}
            className={({ isActive }) =>
              `nav-item${isActive ? ' active' : ''}`
            }
            onClick={onNavigate}
          >
            <item.icon size={18} aria-hidden="true" />
            <span>{labelFor(t, item)}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-footer">
        <button onClick={toggleLocale} className="locale-toggle" title={t('navigation.actions.switchLanguage')} aria-label={t('navigation.actions.switchLanguage')}>
          <Globe size={16} aria-hidden="true" />
          <span style={{ fontSize: '12px', marginInlineStart: '6px' }} lang={otherLocale(locale)}>
            {LOCALE_BADGE[otherLocale(locale)]}
          </span>
        </button>

        <div className="user-info-sidebar">
          <span className="user-name-sidebar">{user?.name || t('navigation.user.fallbackName')}</span>
          <span className="user-role-sidebar">{user?.role ? translateRole(t, user.role) : ''}</span>
        </div>

        <NavLink to="/account/password" className="account-password-link" onClick={onNavigate} title={t('navigation.actions.changePassword')} aria-label={t('navigation.actions.changePassword')}>
          <KeyRound size={18} aria-hidden="true" />
        </NavLink>

        <button onClick={handleLogout} className="logout-btn" title={t('navigation.actions.logout')} aria-label={t('navigation.actions.logout')}>
          <LogOut size={18} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}

export default Sidebar;

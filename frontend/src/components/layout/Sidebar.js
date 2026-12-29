import { portalFamilyOf } from '../../utils/portalFamily';
import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../store';
import { authService } from '../../services/api';
import { useLocale } from '../../hooks/useLocale';
import { translateRole } from '../../i18n/enums';
import { can, isMenuItemVisible } from '../../utils/access';
import { permittedAdminAreas } from '../../pages/AdminWorkspace';
import { otherLocale, LOCALE_BADGE } from '../../i18n/config';
import { Boxes, LayoutDashboard, Briefcase, Users, Package, Truck, Wrench, Shield, DollarSign, Receipt, ClipboardList, ListChecks, PackageCheck, KeyRound, LogOut, Globe, HardHat, Bot, ChevronDown, Settings as SettingsIcon, SlidersHorizontal, Warehouse, TrendingUp, Wallet } from 'lucide-react';

// Labels are catalog keys (navigation.items.*), never literal text. App.js guards each page with the same item.
// The first visible item is the role's start page. `group` puts an item under a heading, `account` in the footer.
export const mainMenuItems = [
  // Tasks, approvals and notifications in one place, so either grant opens it.
  { path: '/my-actions', icon: ListChecks, labelKey: 'myActions', when: (user) => can(user, 'actions') || can(user, 'approvals') },
  { path: '/dashboard', icon: LayoutDashboard, labelKey: 'dashboard', module: 'dashboard' },
  { path: '/projects', icon: Briefcase, labelKey: 'projects', module: 'projects' },
  { path: '/inventory', group: 'supply', icon: Package, labelKey: 'inventory', module: 'inventory', openWith: ['items', 'view'] },
  { path: '/deliveries', group: 'supply', icon: PackageCheck, labelKey: 'deliveries', module: 'procurement', action: 'receive' },
  { path: '/warehouses', group: 'supply', icon: Warehouse, labelKey: 'warehouses', module: 'warehouses' },
  { path: '/reservations', group: 'supply', icon: Boxes, labelKey: 'reservations', module: 'warehouses' },
  { path: '/procurement/comparison', group: 'supply', icon: ClipboardList, labelKey: 'procurementComparison', module: 'procurement', action: 'see_supplier_value' },
  { path: '/suppliers', group: 'supply', icon: Truck, labelKey: 'suppliers', module: 'suppliers' },
  { path: '/assets', group: 'supply', icon: Wrench, labelKey: 'assets', module: 'assets' },
  { path: '/invoices', group: 'finance', icon: Receipt, labelKey: 'invoices', module: 'invoices' },
  { path: '/expenses', group: 'finance', icon: DollarSign, labelKey: 'expenses', module: 'expenses' },
  { path: '/cash-flow', group: 'finance', icon: TrendingUp, labelKey: 'cashFlow', module: 'finance-ledger' },
  { path: '/hr', group: 'people', icon: Users, labelKey: 'hr', module: 'hr', end: true },
  { path: '/hr/payroll', group: 'people', icon: Wallet, labelKey: 'payroll', module: 'payroll' },
  { path: '/clients', group: 'clients', icon: Users, labelKey: 'clients', module: 'clients' },
  { path: '/legal', group: 'clients', icon: Shield, labelKey: 'legal', module: 'legal' },
  { path: '/admin', group: 'admin', icon: SettingsIcon, labelKey: 'adminWorkspaces', when: (user) => permittedAdminAreas(user).length > 0 },
  // Settings is the ledger account mapping, which the API limits to the company authorities.
  { path: '/settings', group: 'admin', icon: SettingsIcon, labelKey: 'settings', module: 'finance-ledger', topRole: true },
  { path: '/agent-activity', group: 'admin', icon: Bot, labelKey: 'agentActivity', module: 'agent', topRole: true },
  { path: '/notification-preferences', account: true, icon: SlidersHorizontal, labelKey: 'notificationPreferences', module: 'notifications' },
];

// Consecutive items of one group. A group with a single item needs no heading.
export function menuSections(items) {
  const sections = [];
  for (const item of items) {
    const last = sections[sections.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else sections.push({ group: item.group, items: [item] });
  }
  return sections.map((section) => (section.group && section.items.length === 1 ? { ...section, group: undefined, key: section.group } : { ...section, key: section.group || 'main' }));
}

// Short menus start fully open; long ones start with their groups closed. The user's own choice is remembered.
const LONG_MENU = 12;
const STORED = 'menuGroups';
const readGroups = () => { try { return JSON.parse(localStorage.getItem(STORED)) || {}; } catch (e) { return {}; } };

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
  const visibleItems = portalMenu || mainMenuItems.filter((item) => isMenuItemVisible(user, item));
  const menuItems = visibleItems.filter((item) => !item.account);
  const accountItems = visibleItems.filter((item) => item.account);
  const { pathname } = useLocation();
  const [chosen, setChosen] = useState(readGroups);
  const holdsPage = (items) => items.some((item) => pathname === item.path || pathname.startsWith(`${item.path}/`));
  const isOpen = (section) => chosen[section.group] ?? (menuItems.length <= LONG_MENU || holdsPage(section.items));
  const toggleGroup = (section) => {
    const next = { ...chosen, [section.group]: !isOpen(section) };
    setChosen(next);
    localStorage.setItem(STORED, JSON.stringify(next));
  };
  const link = (item) => (
    <NavLink key={item.path} to={item.path} end={item.end} onClick={onNavigate}
      className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
      <item.icon size={18} aria-hidden="true" />
      <span>{labelFor(t, item)}</span>
    </NavLink>
  );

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
        {menuSections(menuItems).map((section) => (section.group ? (
          <div className="nav-group" key={section.key}>
            <button type="button" className="nav-group-toggle" aria-expanded={isOpen(section)} aria-controls={`menu-${section.key}`}
              onClick={() => toggleGroup(section)}>
              <span>{t(`navigation.groups.${section.group}`)}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            <div id={`menu-${section.key}`} hidden={!isOpen(section)}>{section.items.map(link)}</div>
          </div>
        ) : <React.Fragment key={section.key}>{section.items.map(link)}</React.Fragment>))}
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

        {accountItems.map((item) => (
          <NavLink key={item.path} to={item.path} className="account-password-link" onClick={onNavigate} title={labelFor(t, item)} aria-label={labelFor(t, item)}>
            <item.icon size={18} aria-hidden="true" />
          </NavLink>
        ))}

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

import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { authService } from '../../services/api';
import { useLocale } from '../../hooks/useLocale';
import { isMenuItemVisible } from '../../utils/access';
import { portalFamilyOf } from '../../utils/portalFamily';
import { isTopRole } from '../../utils/roles';
import { mainMenuItems } from './Sidebar';
import '../../styles/mobile.css';

const SLOTS = 4;
// Order of preference only: what a user gets is always taken from their own visible menu.
const FIRST = ['/my-actions', '/projects'];
const STORE = ['/deliveries', '/inventory', '/reservations'];
const OFFICE = ['/invoices', '/expenses', '/hr', '/hr/payroll', '/deliveries', '/suppliers', '/clients', '/legal'];

// Menu names too long for a fifth of a phone's width.
const SHORT = { invoices: 'navigation.mobile.invoices' };

export function mobileDestinations(user) {
  if (!user || portalFamilyOf(user.role)) return [];
  const visible = mainMenuItems.filter((item) => !item.account && isMenuItemVisible(user, item));
  const has = (path) => visible.some((item) => item.path === path);
  // People on site and in the store have no company dashboard; everyone else works from the office first.
  const jobs = has('/dashboard') ? [...(isTopRole(user.role) ? ['/dashboard'] : []), ...OFFICE] : [...STORE, ...OFFICE];
  const order = [...FIRST, ...jobs];
  const rank = (item) => (order.includes(item.path) ? order.indexOf(item.path) : order.length);
  return [...visible].sort((a, b) => rank(a) - rank(b)).slice(0, SLOTS);
}

const NO_KEYBOARD = ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image'];
const opensKeyboard = (element) => Boolean(element) && (element.tagName === 'TEXTAREA' || element.isContentEditable
  || (element.tagName === 'INPUT' && !NO_KEYBOARD.includes(element.type)));

// The bar leaves while a field is being filled in, so the keyboard does not push it over the form. It returns a moment
// after the field loses focus: at once, it would slide under the finger that is pressing the form's own button.
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => setTyping(opensKeyboard(document.activeElement)), 300); };
    // Pressing a button focuses it, so that waits too.
    const onFocusIn = (event) => { if (opensKeyboard(event.target)) { clearTimeout(timer); setTyping(true); } else later(); };
    const onFocusOut = later;
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => { clearTimeout(timer); document.removeEventListener('focusin', onFocusIn); document.removeEventListener('focusout', onFocusOut); };
  }, []);
  return typing;
}

// The keyboard covers the page without resizing it, so dialogs take the height that is really visible (mobile.css).
function useVisibleHeight() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    const root = document.documentElement;
    const update = () => {
      // Pinch zoom also shrinks the visible area; only the keyboard should resize a dialog.
      if (view.scale > 1.01) return;
      root.style.setProperty('--visible-height', `${Math.round(view.height)}px`);
      root.style.setProperty('--visible-top', `${Math.round(view.offsetTop)}px`);
    };
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
      root.style.removeProperty('--visible-height');
      root.style.removeProperty('--visible-top');
    };
  }, []);
}

export default function MobileNav({ onOpenMenu }) {
  const { t } = useLocale();
  const items = mobileDestinations(authService.getCurrentUser());
  const shown = items.length > 0;
  const typing = useTyping();
  useVisibleHeight();
  // Room under the page for the bar.
  useEffect(() => {
    document.documentElement.classList.toggle('has-mobile-nav', shown);
    return () => document.documentElement.classList.remove('has-mobile-nav');
  }, [shown]);

  if (!shown) return null;
  return (
    <nav className="mobile-nav" aria-label={t('navigation.mobile.label')} hidden={typing}>
      {items.map((item) => (
        <NavLink key={item.path} to={item.path} end={item.end} className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <item.icon size={22} aria-hidden="true" />
          <span>{t(SHORT[item.labelKey] || `navigation.items.${item.labelKey}`)}</span>
        </NavLink>
      ))}
      <button type="button" className="mobile-nav-item" onClick={onOpenMenu}>
        <Menu size={22} aria-hidden="true" />
        <span>{t('navigation.mobile.menu')}</span>
      </button>
    </nav>
  );
}

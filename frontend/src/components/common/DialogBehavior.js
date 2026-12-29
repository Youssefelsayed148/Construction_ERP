import { useEffect, useRef } from 'react';
import { useLocale } from '../../hooks/useLocale';

const OVERLAY = '.modal-overlay';
const FIELDS = 'input:not([type=hidden]), select, textarea';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let nextId = 0;
const idOf = (element) => {
  if (!element.id) { nextId += 1; element.id = `dialog-field-${nextId}`; }
  return element.id;
};
const topDialog = () => [...document.querySelectorAll(OVERLAY)].pop()?.querySelector('.modal') || null;
const visible = (element) => element.getClientRects().length > 0;

// Which translated message explains why the browser refuses a value. A step mismatch is left to the server: amounts
// saved with more decimals than the field's step must stay editable.
export function validationKey({ validity } = {}) {
  if (!validity) return null;
  if (validity.valueMissing) return 'required';
  if (validity.typeMismatch || validity.patternMismatch || validity.badInput) return 'format';
  if (validity.rangeUnderflow) return 'min';
  if (validity.rangeOverflow) return 'max';
  return null;
}

// One place for what every dialog of the product must do, whichever page draws it (.modal-overlay > .modal):
//  - it is announced as a dialog with its title, focus enters it, stays in it and returns to the button that opened it;
//  - Escape closes it; a click outside does so only while nothing was typed;
//  - a Save button that sits outside the form still checks the required fields, in the user's language;
//  - a label drawn above a field (.form-group) names that field for assistive technology;
//  - a double click on a form's Save button saves once (in pages too, not only in dialogs).
export default function DialogBehavior() {
  const { t } = useLocale();
  const translate = useRef(t);
  translate.current = t;

  useEffect(() => {
    const opened = new Map(); // overlay -> the element that had the focus before it
    const typed = new WeakSet();
    const refused = new Set();
    let pressedOn = null;
    let lastFocus = null;

    const nameFields = () => {
      document.querySelectorAll('.form-group > label:not([for])').forEach((label) => {
        const fields = label.parentElement.querySelectorAll(FIELDS);
        if (fields.length !== 1 || label.contains(fields[0]) || fields[0].labels?.length || fields[0].hasAttribute('aria-label')) return;
        label.htmlFor = idOf(fields[0]);
      });
    };
    const setUp = (overlay) => {
      const dialog = overlay.querySelector('.modal');
      if (!dialog) return;
      const active = document.activeElement;
      opened.set(overlay, dialog.contains(active) || active === document.body ? lastFocus : active);
      if (!dialog.hasAttribute('role')) dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      const title = dialog.querySelector('.modal-title');
      if (title && !dialog.hasAttribute('aria-labelledby') && !dialog.hasAttribute('aria-label')) dialog.setAttribute('aria-labelledby', idOf(title));
      const close = dialog.querySelector('.modal-close');
      if (close && !close.hasAttribute('aria-label')) close.setAttribute('aria-label', translate.current('common.close'));
      if (dialog.contains(active)) return;
      // On a phone the keyboard would cover the form, so the focus goes to the dialog itself.
      const first = window.matchMedia?.('(pointer: coarse)').matches ? null
        : [...dialog.querySelectorAll('.modal-body input, .modal-body select, .modal-body textarea')].find((field) => !field.disabled && field.type !== 'hidden' && visible(field));
      if (!first) dialog.tabIndex = -1;
      (first || dialog).focus({ preventScroll: !first });
    };
    const scan = () => {
      nameFields();
      const present = new Set(document.querySelectorAll(OVERLAY));
      [...opened.entries()].forEach(([overlay, from]) => {
        if (present.has(overlay)) return;
        opened.delete(overlay);
        if (!present.size && from?.isConnected && (document.activeElement === document.body || !document.activeElement)) from.focus();
      });
      present.forEach((overlay) => { if (!opened.has(overlay)) setUp(overlay); });
    };

    const clearRefusals = () => { refused.forEach((field) => field.setCustomValidity('')); refused.clear(); };
    const explain = (field) => {
      const key = validationKey(field);
      if (!key) return false;
      field.setCustomValidity(translate.current(`common.validation.${key}`));
      refused.add(field);
      return true;
    };
    const outside = (event) => event.target instanceof Element && event.target.matches(OVERLAY);

    const onPress = (event) => {
      pressedOn = event.target;
      if (outside(event) && typed.has(event.target)) event.stopPropagation();
    };
    const onClick = (event) => {
      if (!(event.target instanceof Element)) return;
      if (outside(event)) {
        // Text selected with the mouse and released outside is not a click outside either.
        if (typed.has(event.target) || (pressedOn && pressedOn !== event.target)) event.stopPropagation();
        return;
      }
      const button = event.target.closest('button');
      if (!button) return;
      // The second click of a double click must not save again: a fast server has already answered the first.
      if (event.detail > 1 && ((button.form && button.type === 'submit') || button.matches('.modal-footer .btn-primary'))) { event.preventDefault(); event.stopPropagation(); return; }
      clearRefusals();
      if (button.form || !button.matches('.modal-footer .btn-primary')) return;
      const form = button.closest('.modal')?.querySelector('form');
      if (!form || form.noValidate) return;
      const invalid = [...form.elements].find((field) => field.willValidate && validationKey(field));
      if (!invalid) return;
      event.preventDefault();
      event.stopPropagation();
      explain(invalid);
      invalid.reportValidity();
    };
    const onInvalid = (event) => explain(event.target);
    const onInput = (event) => {
      if (!(event.target instanceof Element)) return;
      if (refused.has(event.target)) clearRefusals();
      const overlay = event.target.closest(OVERLAY);
      if (overlay) typed.add(overlay);
    };
    const onKey = (event) => {
      const dialog = topDialog();
      if (!dialog || event.defaultPrevented) return;
      if (event.key === 'Escape' && !event.isComposing && !dialog.hasAttribute('data-own-escape')) {
        const button = dialog.querySelector('.modal-close') || dialog.querySelector('.modal-footer button:not(.btn-primary):not(.btn-danger)');
        if (button && !button.disabled) button.click();
      } else if (event.key === 'Tab') {
        const stops = [...dialog.querySelectorAll(FOCUSABLE)].filter(visible);
        if (!stops.length) return;
        const [first, last] = [stops[0], stops[stops.length - 1]];
        const active = document.activeElement;
        const leaving = !dialog.contains(active) || (event.shiftKey ? active === first || active === dialog : active === last);
        if (!leaving) return;
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const onFocus = (event) => { if (event.target instanceof Element && !event.target.closest(OVERLAY)) lastFocus = event.target; };

    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
    const listeners = [['mousedown', onPress], ['click', onClick], ['invalid', onInvalid], ['input', onInput], ['change', onInput], ['focusin', onFocus]];
    listeners.forEach(([name, listener]) => document.addEventListener(name, listener, true));
    document.addEventListener('keydown', onKey);
    return () => {
      observer.disconnect();
      listeners.forEach(([name, listener]) => document.removeEventListener(name, listener, true));
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return null;
}

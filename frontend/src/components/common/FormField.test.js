import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import FormField from './FormField';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('FormField', () => {
  let container; let root;
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); });
  test('connects label, hint, and validation error accessibly', () => {
    act(() => root.render(<FormField id="title" label="Title" required hint="Short title" error="required" />));
    expect(container.querySelector('label').htmlFor).toBe('title');
    expect(container.querySelector('input').getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('input').getAttribute('aria-describedby')).toBe('title-hint title-error');
    expect(container.querySelector('[role="alert"]').textContent).toBe('common.validation.required');
  });
  test('shows a date the API returned as an instant, and lets amounts have decimals', () => {
    act(() => root.render(<><FormField id="start" label="Start" type="date" value="2027-03-10T00:00:00.000Z" onChange={() => {}} /><FormField id="value" label="Value" type="number" value="1500.75" onChange={() => {}} /></>));
    expect(container.querySelector('#start').value).toBe('2027-03-10');
    expect(container.querySelector('#value').checkValidity()).toBe(true);
  });
  test('a required field is required for the browser too, so an empty save is stopped on the page', () => {
    act(() => root.render(<FormField id="title" label="Title" required value="" onChange={() => {}} />));
    expect(container.querySelector('input').required).toBe(true);
  });
});

import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import DialogBehavior, { validationKey } from './DialogBehavior';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

// The markup every page uses for its dialogs, with the Save button outside the form.
function Page({ onSave }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  return (
    <div>
      <DialogBehavior />
      <button id="open" onClick={() => setOpen(true)}>Add</button>
      {open && <div className="modal-overlay" onClick={() => setOpen(false)}><div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header"><h3 className="modal-title">New record</h3><button className="modal-close" onClick={() => setOpen(false)}>&times;</button></div>
        <div className="modal-body"><form onSubmit={onSave}>
          <div className="form-group"><label className="form-label">Name</label><input className="form-input" required value={name} onChange={(e) => setName(e.target.value)} /></div>
        </form></div>
        <div className="modal-footer"><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={onSave}>Save</button></div>
      </div></div>}
    </div>
  );
}

describe('DialogBehavior', () => {
  let container; let root; let onSave;
  const get = (selector) => container.querySelector(selector);
  const flush = () => act(async () => { await Promise.resolve(); });
  const click = async (element) => { await act(async () => { element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); element.click(); }); await flush(); };
  const type = (value) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(get('input'), value);
    get('input').dispatchEvent(new Event('input', { bubbles: true }));
  });
  beforeEach(async () => {
    Element.prototype.getClientRects = () => [{}];
    onSave = jest.fn((event) => event.preventDefault());
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    await act(async () => root.render(<Page onSave={onSave} />));
    get('#open').focus();
    await click(get('#open'));
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  test('the second click of a double click does not save again', async () => {
    await type('Cement');
    const save = get('.modal-footer .btn-primary');
    await act(async () => { save.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
    await act(async () => { save.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 })); });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  test('names the dialog and its field, moves the focus in and gives it back', async () => {
    expect(get('.modal').getAttribute('role')).toBe('dialog');
    expect(document.getElementById(get('.modal').getAttribute('aria-labelledby')).textContent).toBe('New record');
    expect(get('.modal-close').getAttribute('aria-label')).toBe('common.close');
    expect(get('input').labels[0].textContent).toBe('Name');
    expect(document.activeElement).toBe(get('input'));
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await flush();
    expect(get('.modal')).toBeNull();
    expect(document.activeElement).toBe(get('#open'));
  });

  test('Tab stays inside the dialog', async () => {
    const save = get('.modal-footer .btn-primary');
    save.focus();
    await act(async () => { save.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); });
    expect(document.activeElement).toBe(get('.modal-close'));
  });

  test('a click outside closes an untouched dialog and never one with typed text', async () => {
    await type('Cement');
    await click(get('.modal-overlay'));
    expect(get('.modal')).not.toBeNull();
    expect(get('input').value).toBe('Cement');
    await click(get('.modal-close'));
    await click(get('#open'));
    await click(get('.modal-overlay'));
    expect(get('.modal')).toBeNull();
  });

  test('a Save button outside the form checks the required fields in the user language', async () => {
    await click(get('.modal-footer .btn-primary'));
    expect(onSave).not.toHaveBeenCalled();
    expect(get('input').validationMessage).toBe('common.validation.required');
    await type('Cement');
    await click(get('.modal-footer .btn-primary'));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  test('a stored amount with more decimals than the step does not block saving', () => {
    expect(validationKey({ validity: { stepMismatch: true } })).toBeNull();
    expect(validationKey({ validity: { rangeUnderflow: true } })).toBe('min');
  });
});

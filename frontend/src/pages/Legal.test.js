import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Legal from './Legal';

jest.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: require('../testUtils/systemText').systemText }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

const ok = (body) => ({ ok: true, json: async () => body });

describe('Legal documents form', () => {
  let container; let root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn((url, options) => {
      if (options?.method) return Promise.resolve(ok({ success: true }));
      if (url.includes('/projects?')) return Promise.resolve(ok({ success: true, data: [{ id: 5, code: 'PRJ-005', name_en: 'Tower' }] }));
      return Promise.resolve(ok({ success: true, data: [] }));
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete global.fetch;
  });

  test('a new document posts its project and no status', async () => {
    await act(async () => root.render(<Legal />));
    await act(async () => { [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Add Document')).click(); });
    const modal = container.querySelector('.modal');
    const set = (element, value, proto, event) => act(async () => {
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event(event, { bubbles: true }));
    });
    await set(modal.querySelector('input'), 'Permit 1', window.HTMLInputElement, 'input');
    await set(modal.querySelector('select'), '5', window.HTMLSelectElement, 'change');
    await act(async () => { modal.querySelector('.modal-footer .btn-primary').click(); });

    const post = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ title: 'Permit 1', document_type: 'contract', description: '', submitted_by: '', project_id: 5 });
  });
});

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PhaseModal, MilestoneModal } from './ProjectDetail';

global.IS_REACT_ACT_ENVIRONMENT = true;
const t = (key) => key;
const ok = (body) => ({ ok: true, json: async () => body });

describe('project phase and milestone forms', () => {
  let container; let root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn(() => Promise.resolve(ok({ success: true })));
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete global.fetch;
  });

  const set = (element, value) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const save = () => act(async () => { container.querySelector('.modal-footer .btn-primary').click(); });
  const sent = () => JSON.parse(global.fetch.mock.calls[0][1].body);
  const render = (node) => act(async () => root.render(node));
  const props = { locale: 'en', t, projectId: 5, onClose: () => {}, onSave: () => {} };

  test('a new phase sends end_date and nothing the create API rejects', async () => {
    await render(<PhaseModal {...props} phase={{}} />);
    const [nameEn, nameAr] = container.querySelectorAll('input');
    await set(nameEn, 'Structure');
    await set(nameAr, 'الهيكل');
    await set(container.querySelectorAll('input[type="date"]')[1], '2026-09-30');
    await save();
    expect(sent()).toEqual({ name_en: 'Structure', name_ar: 'الهيكل', start_date: null, end_date: '2026-09-30' });
  });

  test('editing a phase keeps its dates and does not send unchanged progress', async () => {
    await render(<PhaseModal {...props} phase={{ id: 2, name_en: 'A', name_ar: 'أ', status: 'active', completion_percentage: '40.00', start_date: '2026-01-05', end_date: '2026-02-05' }} />);
    await save();
    expect(sent()).toEqual({ name_en: 'A', name_ar: 'أ', status: 'active', start_date: '2026-01-05', end_date: '2026-02-05' });
  });

  test('without the progress grant the progress field cannot be changed', async () => {
    await render(<PhaseModal {...props} canSetProgress={false} phase={{ id: 2, name_en: 'A', name_ar: 'أ', status: 'active', completion_percentage: '40.00' }} />);
    expect([...container.querySelectorAll('input')].find((input) => input.value === '40.00').disabled).toBe(true);
  });

  test('clearing the achieved date of a milestone sends null', async () => {
    await render(<MilestoneModal {...props} milestone={{ id: 3, title_en: 'Roof', title_ar: 'السقف', target_date: '2026-05-01', achieved_date: '2026-05-02', status: 'achieved' }} />);
    await set([...container.querySelectorAll('input')].find((input) => input.value === '2026-05-02'), '');
    await save();
    expect(sent().achieved_date).toBeNull();
  });

  test('the milestone form sends only stored fields', async () => {
    await render(<MilestoneModal {...props} milestone={{}} />);
    const [titleEn, titleAr, target] = container.querySelectorAll('input');
    await set(titleEn, 'Roof');
    await set(titleAr, 'السقف');
    await set(target, '2026-05-01');
    await save();
    expect(sent()).toEqual({ title_en: 'Roof', title_ar: 'السقف', target_date: '2026-05-01' });
  });
});

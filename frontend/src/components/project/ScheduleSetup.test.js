import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import ScheduleCalendars from './ScheduleCalendars';
import ScheduleImport from './ScheduleImport';
import ScheduleLinks from './ScheduleLinks';
import WbsTree from './WbsTree';
import { ActivitiesTab } from '../../pages/Schedule';
import { signInAs } from '../../testUtils/session';

jest.mock('../../hooks/useLocale', () => {
  const locale = { locale: 'en', dir: 'ltr', t: (key, params) => (params && !params.defaultValue ? `${key} ${Object.values(params).join('|')}` : key) };
  return { useLocale: () => locale };
});
global.IS_REACT_ACT_ENVIRONMENT = true;

const ACTIVITIES = [{ id: 5, activity_code: 'A1', name: 'Dig' }, { id: 6, activity_code: 'A2', name: 'Pour' }];
let container; let root; let previousFetch; let answers;
beforeEach(() => {
  previousFetch = global.fetch;
  answers = { '/schedule/activities?': ACTIVITIES };
  global.fetch = jest.fn(async (url, options = {}) => {
    const key = Object.keys(answers).find((part) => `${options.method || 'GET'} ${url}`.includes(part));
    const answer = typeof answers[key] === 'function' ? answers[key](JSON.parse(options.body || 'null')) : answers[key] || [];
    const body = answer.error_code ? { success: false, error: 'server words', ...answer } : { success: true, data: answer };
    return { ok: !answer.error_code, status: answer.error_code ? 409 : 200, headers: { get: () => null }, json: async () => body, clone() { return this; } };
  });
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });

const flush = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const show = async (element) => { await act(async () => { root.render(<MemoryRouter>{element}</MemoryRouter>); }); await flush(); };
const button = (text, index = 0) => [...container.querySelectorAll('button')].filter((node) => node.textContent.trim() === text)[index];
const press = async (text, index) => { await act(async () => { button(text, index).click(); }); await flush(); };
const set = async (selector, value) => act(async () => {
  const node = container.querySelector(selector);
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
  node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const sent = (method) => global.fetch.mock.calls.filter(([, options]) => options?.method === method).map(([url, options]) => [String(url).split('/api')[1], options.body && JSON.parse(options.body)]);

const LINKS = [{ id: 9, predecessor_id: 5, successor_id: 6, predecessor_code: 'A1', predecessor_name: 'Dig', successor_code: 'A2', successor_name: 'Pour', relationship_type: 'FS', lag_days: 2 }];
const MILESTONES = [{ id: 3, title: 'Handover', target_date: '2026-09-01', schedule_activity_id: 6, activity_code: 'A2', activity_name: 'Pour', activity_percent_complete: '40.00' }, { id: 4, title: 'Start', schedule_activity_id: null }];

test('a planner adds a link from lists, reads a refused circle in plain words, and removes a link after confirming', async () => {
  signInAs('planning_engineer', { projectId: 7 });
  Object.assign(answers, { 'GET /api/schedule/relationships': LINKS, 'POST /api/schedule/relationships': { error_code: 'schedule_link_circle' } });
  await show(<ScheduleLinks projectId="7" />);
  expect(container.textContent).toContain('A1 · Dig');
  await press('schedule.links.add');
  await press('common.save');
  expect(sent('POST')).toEqual([]);
  await set('#link-predecessor_id', '6');
  // The other end leaves the list, so an activity cannot be linked to itself.
  expect([...container.querySelectorAll('#link-successor_id option')].map((option) => option.value)).toEqual(['', '5']);
  await set('#link-successor_id', '5');
  await set('#link-lag', '-2');
  await press('common.save');
  expect(sent('POST')).toEqual([['/schedule/relationships', { project_id: 7, predecessor_id: 6, successor_id: 5, relationship_type: 'FS', lag_days: -2 }]]);
  expect(container.textContent).toContain('errors.schedule_link_circle');
  expect(container.textContent).not.toContain('server words');
  await press('schedule.links.remove');
  expect(sent('DELETE')).toEqual([]);
  await act(async () => { container.querySelector('.modal-footer .btn-danger').click(); });
  await flush();
  expect(sent('DELETE')[0][0]).toBe('/schedule/relationships/9');
});

test('a milestone is linked to an activity and the link is taken off again', async () => {
  signInAs('project_manager', { projectId: 7 });
  answers['GET /api/schedule/schedule/milestones'] = MILESTONES;
  await show(<ScheduleLinks projectId="7" />);
  await press('schedule.links.linkActivity');
  await set('#milestone-activity', '5');
  await press('common.save');
  await press('schedule.links.remove');
  await act(async () => { container.querySelector('.modal-footer .btn-danger').click(); });
  await flush();
  expect(sent('POST')).toEqual([['/schedule/schedule/milestones/4/link', { schedule_activity_id: 5 }], ['/schedule/schedule/milestones/3/link', { schedule_activity_id: null }]]);
});

test('a site engineer reads links, calendars and the WBS without buttons that change them', async () => {
  signInAs('site_engineer', { projectId: 7 });
  Object.assign(answers, { 'GET /api/schedule/relationships': LINKS, 'GET /api/schedule/schedule/milestones': MILESTONES,
    'GET /api/schedule/calendars': [{ id: 1, name: 'Six days', work_days: [0, 6], exceptions: [] }], 'GET /api/projects/7/wbs': [{ id: 1, code: '1', name: 'Structure', parent_id: null }] });
  await show(<><ScheduleLinks projectId="7" /><ScheduleCalendars projectId="7" /><WbsTree projectId="7" /></>);
  expect(container.textContent).toContain('Six days');
  expect(container.textContent).toContain('Structure');
  expect(container.querySelectorAll('button')).toHaveLength(0);
});

test('a calendar needs a name and a working day, and is saved with its special days', async () => {
  signInAs('planning_engineer', { projectId: 7 });
  await show(<ScheduleCalendars projectId="7" />);
  await press('schedule.calendars.add');
  const days = container.querySelectorAll('fieldset:first-of-type input[type="checkbox"]');
  await act(async () => { [...days].filter((day) => day.checked).forEach((day) => day.click()); });
  // Each click works on the latest choice, so press until none is left.
  while ([...days].some((day) => day.checked)) await act(async () => { [...days].find((day) => day.checked).click(); }); // eslint-disable-line no-loop-func
  await set('#calendar-name', ' Six days ');
  await press('common.save');
  expect(container.textContent).toContain('schedule.calendars.oneDay');
  await act(async () => { days[0].click(); });
  await press('schedule.calendars.addDay');
  await press('schedule.calendars.addDay');
  await set('input[type="date"]', '2026-10-06');
  await press('common.save');
  expect(sent('POST')).toEqual([['/schedule/calendars', { project_id: 7, name: 'Six days', is_default: false, work_days: [6], exceptions: [{ date: '2026-10-06', is_workday: false, note: '' }] }]]);
});

test('the WBS shows its levels; a part is added below, renamed, and deleted only when nothing uses it', async () => {
  signInAs('owner', { projectId: 7 });
  answers['GET /api/projects/7/wbs'] = [{ id: 1, code: '1', name: 'Structure', name_en: 'Structure', name_ar: 'الهيكل', parent_id: null, sort_order: 0, work_package_count: 0 },
    { id: 2, code: '1.1', name: 'Slabs', parent_id: 1, sort_order: 3, work_package_count: 0 }, { id: 3, code: '2', name: 'Finishes', parent_id: null, work_package_count: 2 }];
  await show(<WbsTree projectId="7" />);
  expect(container.querySelector('.wbs-tree .wbs-tree').textContent).toContain('Slabs');
  expect([0, 1, 2].map((index) => button('common.delete', index).disabled)).toEqual([true, false, true]);
  await press('schedule.wbs.addBelow', 1);
  await set('#wbs-code', '1.1.1');
  await press('common.save');
  expect(container.textContent).toContain('schedule.wbs.oneName');
  await set('#wbs-name_ar', 'بلاطة');
  await press('common.save');
  expect(sent('POST')).toEqual([['/projects/7/wbs', { code: '1.1.1', name: 'بلاطة', name_en: '', name_ar: 'بلاطة', sort_order: 0, parent_id: 2 }]]);
  await press('common.edit');
  await set('#wbs-name_ar', '');
  await press('common.save');
  expect(sent('PUT')).toEqual([['/projects/7/wbs/1', { code: '1', name: 'Structure', name_en: 'Structure', name_ar: '', sort_order: 0 }]]);
  await press('common.delete', 1);
  expect(sent('DELETE')).toEqual([]);
  await act(async () => { container.querySelector('.modal-footer .btn-danger').click(); });
  await flush();
  expect(sent('DELETE')[0][0]).toBe('/projects/7/wbs/2');
});

describe('CSV import', () => {
  const choose = async (text, size = text.length) => {
    const input = container.querySelector('input[type="file"]');
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'plan.csv', size, text: async () => text }] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush();
  };
  const good = (removed) => ({ activities: [{ line: 2, id: null, activity_code: 'A9', name: 'New work' }, { line: 3, id: 5, activity_code: 'A1', name: 'Dig' }], links: [], errors: [], counts: { created: 1, updated: 1, links: 0, removed } });

  test('bad rows are listed and cannot be imported; a file that is not text is refused here', async () => {
    signInAs('planning_engineer', { projectId: 7 });
    answers['POST /api/schedule/activities/import'] = { ...good(0), errors: [{ line: 4, column: 'planned_start', code: 'date' }] };
    await show(<ScheduleImport projectId="7" onClose={() => {}} onImported={() => {}} />);
    await choose('PK\0binary');
    expect(container.textContent).toContain('schedule.import.notText');
    await choose('x', 5e6);
    expect(container.textContent).toContain('schedule.import.tooLarge');
    expect(sent('POST')).toEqual([]);
    await choose('activity_code,name');
    expect(sent('POST')).toEqual([['/schedule/activities/import', { project_id: 7, csv: 'activity_code,name', replace: false, dry_run: true }]]);
    expect(container.textContent).toContain('schedule.import.problems.date');
    expect(button('schedule.import.run')).toBeUndefined();
  });

  test('a good file shows its rows and is imported on request', async () => {
    signInAs('planning_engineer', { projectId: 7 });
    answers['POST /api/schedule/activities/import'] = (body) => (body.dry_run ? good(0) : { created: 1, updated: 1, links: 0, removed: 0 });
    const onImported = jest.fn();
    await show(<ScheduleImport projectId="7" onClose={() => {}} onImported={onImported} />);
    await choose('csv');
    expect(container.textContent).toContain('New work');
    await press('schedule.import.run');
    expect(sent('POST')[1][1]).toEqual({ project_id: 7, csv: 'csv', replace: false });
    expect(onImported).toHaveBeenCalledWith({ created: 1, updated: 1, links: 0, removed: 0 });
  });

  test('replacing the schedule checks the file again and asks for the word to be typed', async () => {
    signInAs('project_manager', { projectId: 7 });
    answers['POST /api/schedule/activities/import'] = (body) => (body.dry_run ? good(body.replace ? 12 : 0) : { created: 2, updated: 0, links: 0, removed: 12 });
    await show(<ScheduleImport projectId="7" onClose={() => {}} onImported={() => {}} />);
    await choose('csv');
    await act(async () => { container.querySelector('input[type="checkbox"]').click(); });
    await flush();
    expect(sent('POST')[1][1]).toMatchObject({ replace: true, dry_run: true });
    await press('schedule.import.runReplace');
    const confirm = container.querySelector('.modal-footer .btn-danger');
    expect(confirm.disabled).toBe(true);
    await set('#confirm-dialog-text', 'schedule.import.confirmWord');
    await act(async () => { confirm.click(); });
    await flush();
    expect(sent('POST')[2][1]).toEqual({ project_id: 7, csv: 'csv', replace: true });
  });

  test.each([['planning_engineer', true], ['project_manager', true], ['owner', true], ['site_engineer', false], ['manager', false]])('%s sees the import button: %s', async (role, visible) => {
    signInAs(role, { projectId: 7 });
    await show(<ActivitiesTab projectId="7" locale="en" t={(key) => key} />);
    expect(Boolean(button('schedule.import.open'))).toBe(visible);
  });
});

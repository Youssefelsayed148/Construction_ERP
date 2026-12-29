import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import TabBar from './TabBar';
import LinkedItem from '../layout/LinkedItem';
import { useUrlTab } from '../../hooks/useUrlTab';
import { loadPage } from '../../utils/lazyPage';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key }) }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let search;
function Page() {
  search = useLocation().search;
  const [tab, setTab] = useUrlTab(['ncrs', 'tests', 'mockups'], 'ncrs');
  return (<main className="main-content"><LinkedItem />
    <TabBar label="Quality" active={tab} onSelect={setTab} items={[{ key: 'ncrs', label: 'NCRs' }, { key: 'tests', label: 'Tests', count: 3 }, { key: 'mockups', label: 'Mock-ups', more: true }]} />
    <p data-item-id="12">{tab}</p></main>);
}

describe('tabs in the address', () => {
  let container; let root;
  const open = (path) => act(async () => root.render(<MemoryRouter initialEntries={[path]}><Page /></MemoryRouter>));
  const tabs = () => [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
  const press = (text) => act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === text).click());
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  test('opens the tab in the address, an unknown one falls back, and choosing a tab updates the address', async () => {
    await open('/x?tab=tests&item=12');
    expect(container.querySelector('[aria-selected="true"]').textContent).toBe('Tests3');
    expect(container.querySelector('p').className).toBe('linked-item');
    await press('NCRs');
    expect(search).toBe('?tab=ncrs');
  });

  test('an unknown tab falls back', async () => {
    await open('/x?tab=nothing');
    expect(container.querySelector('p').textContent).toBe('ncrs');
  });

  test('rare tabs wait under More, and the open one joins the row', async () => {
    await open('/x');
    expect(tabs()).toEqual(['NCRs', 'Tests3']);
    await press('common.more');
    await press('Mock-ups');
    expect(tabs()).toEqual(['NCRs', 'Tests3', 'Mock-ups']);
    expect(search).toBe('?tab=mockups');
  });

  test('a page that is gone after a deployment refreshes the app once, then reports the failure', async () => {
    sessionStorage.clear();
    const reload = jest.fn(); const load = jest.fn().mockRejectedValue(new Error('ChunkLoadError'));
    loadPage(load, reload); await act(async () => {});
    expect(reload).toHaveBeenCalledTimes(1);
    await expect(loadPage(load, reload)).rejects.toThrow('ChunkLoadError');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

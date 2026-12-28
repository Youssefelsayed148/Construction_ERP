import React from 'react';

const RELOADED_AT = 'pageReloadedAt';

// A page's code is fetched when it is first opened. After a new version is deployed the old file names are gone, so a
// failed load refreshes the app once; if it still fails (or the device is offline) the page boundary offers a retry.
export async function loadPage(load, reload = () => window.location.reload()) {
  try {
    return await load();
  } catch (error) {
    const last = Number(sessionStorage.getItem(RELOADED_AT) || 0);
    if (!navigator.onLine || Date.now() - last < 60000) throw error;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
    reload();
    return new Promise(() => {}); // the refresh replaces this page
  }
}

export default function lazyPage(load) {
  const Page = React.lazy(() => loadPage(load));
  Page.preload = () => load().catch(() => {});
  return Page;
}

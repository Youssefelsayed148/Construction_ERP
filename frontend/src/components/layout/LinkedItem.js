import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const WAIT_MS = 10000;

// A link such as /projects/5/qhse?tab=ncrs&item=12 brings the record into view: once the page has drawn the row that
// carries data-item-id="12", it is scrolled to and marked. Lists only add the attribute to their rows.
export default function LinkedItem() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const id = new URLSearchParams(search).get('item');
    if (!id || !/^[\w-]+$/.test(id)) return undefined;
    let timer;
    const find = () => {
      const row = document.querySelector(`.main-content [data-item-id="${id}"]`);
      if (!row) return false;
      row.classList.add('linked-item');
      row.scrollIntoView?.({ block: 'center' });
      return true;
    };
    if (find()) return undefined;
    const observer = new MutationObserver(() => { if (find()) { observer.disconnect(); clearTimeout(timer); } });
    observer.observe(document.body, { childList: true, subtree: true });
    timer = setTimeout(() => observer.disconnect(), WAIT_MS);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, [pathname, search]);
  return null;
}

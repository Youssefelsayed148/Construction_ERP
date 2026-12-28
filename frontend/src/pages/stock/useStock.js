import { useCallback, useEffect, useRef, useState } from 'react';
import { mayLoad } from '../../utils/access';
import { getJson } from '../mywork/api';

const toItem = (row) => ({ id: row.item_id, code: row.item_code, name_en: row.name_en, name_ar: row.name_ar, unit: row.unit, available: Number(row.available_quantity) || 0 });

// What the warehouse holds: { items } or null while unknown. `find(id)` gives the item with its unit and usable quantity.
export default function useStock(user, warehouseId) {
  const allowed = mayLoad(user, 'warehouses');
  const [stock, setStock] = useState(null);
  const [error, setError] = useState(null);
  const request = useRef(0);

  const reload = useCallback(async () => {
    request.current += 1;
    const current = request.current;
    if (!warehouseId || !allowed) { setStock(null); return null; }
    setError(null);
    try {
      const items = ((await getJson(`/warehouses/${warehouseId}`)).data?.stock || []).map(toItem);
      if (current === request.current) setStock({ warehouseId: String(warehouseId), items });
      return items;
    } catch (e) {
      if (current === request.current) { setStock(null); setError(e); }
      return null;
    }
  }, [allowed, warehouseId]);
  useEffect(() => { reload(); return () => { request.current += 1; }; }, [reload]);

  // Never the figures of the warehouse that was chosen before.
  const items = stock && stock.warehouseId === String(warehouseId) ? stock.items : null;
  const find = (id) => items?.find((item) => Number(item.id) === Number(id));
  return { items, find, error, reload };
}

// The usable quantity of a material in a loaded stock list; a material the warehouse never held has none.
export const availableIn = (items) => (id) => (items ? items.find((item) => Number(item.id) === Number(id))?.available ?? 0 : null);

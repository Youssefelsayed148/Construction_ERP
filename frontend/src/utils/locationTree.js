// The flat list of GET /locations/project/:id in reading order, each with its depth. A place whose parent is not in the
// list (not loaded yet) stands at the top, so nothing is ever hidden.
export function orderedTree(locations) {
  const ids = new Set(locations.map((row) => row.id));
  const children = new Map();
  for (const row of locations) {
    const parent = ids.has(row.parent_id) && row.parent_id !== row.id ? row.parent_id : null;
    children.set(parent, [...(children.get(parent) || []), row]);
  }
  const out = [];
  const walk = (parent, depth) => (children.get(parent) || []).forEach((row) => { out.push({ ...row, depth }); walk(row.id, depth + 1); });
  walk(null, 0);
  return out;
}

// A place and everything below it: what it may not be moved under.
export function branchIds(locations, id) {
  const out = new Set([id]);
  for (const row of orderedTree(locations)) if (out.has(row.parent_id)) out.add(row.id);
  return out;
}

// Pickers offer active places only; the one a record already has stays.
export const pickable = (locations, current) => (locations || []).filter((row) => row.is_active !== false || String(row.id) === String(current || ''));

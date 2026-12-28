export const OPEN_GROUPS = ['overdue', 'due_today', 'due_soon', 'awaiting_me'];
export const QUIET_GROUPS = ['delegated', 'recently_completed'];

// One place per record: the most urgent group keeps it. Two tasks that lead to the same decision are one record.
export function groupTodo(buckets = {}) {
  const seen = new Set();
  const groups = {};
  for (const key of [...OPEN_GROUPS, ...QUIET_GROUPS]) {
    groups[key] = (buckets[key] || []).filter((item) => {
      const names = [`#${item.id}`, ...(item.decision ? [item.decision.path] : [])];
      if (names.some((name) => seen.has(name))) return false;
      names.forEach((name) => seen.add(name));
      return true;
    });
  }
  return groups;
}

export const openCount = (groups) => OPEN_GROUPS.reduce((sum, key) => sum + groups[key].length, 0);

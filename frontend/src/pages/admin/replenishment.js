import { translateEnum } from '../../i18n/enums';
import { formatCurrency, formatDate, formatNumber, localizedName } from '../../utils/formatters';

// 'replenishment_policy:<scope>:<ref>' and its JSON value, as business_rules stores them.
export function policyOf(row) {
  const [, scope = 'default', ...ref] = String(row.rule_key || '').split(':');
  let rule = {};
  try { rule = (typeof row.rule_value === 'string' ? JSON.parse(row.rule_value) : row.rule_value) || {}; } catch { /* an unreadable rule is shown as the safe mode, which the sweep uses too */ }
  return { scope, ref: ref.join(':'), rule };
}

const itemName = (row, locale) => [row.material_code, localizedName(row, locale, 'material_name')].filter(Boolean).join(' - ');

// The words of one cell of the replenishment lists; undefined for a column that needs none.
export function replenishmentCell(key, row, t, locale) {
  const { scope, ref, rule } = policyOf(row);
  switch (key) {
    case 'rule_key':
      if (scope === 'category') return `${t('admin.options.category')}: ${translateEnum(t, 'itemCategory', ref)}`;
      if (scope === 'material') return `${t('admin.options.material')}: ${itemName(row, locale) || `#${ref}`}`;
      return t('admin.replenishment.allItems');
    case 'rule_value':
      return [
        t(`admin.options.${rule.mode || 'alert_only'}`, { defaultValue: rule.mode }),
        rule.authority_ceiling != null && t('admin.replenishment.ceiling', { amount: formatCurrency(rule.authority_ceiling, 'EGP', locale) }),
        rule.target_max_stock != null && t('admin.replenishment.maxStock', { quantity: formatNumber(rule.target_max_stock, { locale }) }),
      ].filter(Boolean).join(' · ');
    // The sweep passes over a rule that is switched off inside its value.
    case 'is_active': return t(row.is_active === false || rule.enabled === false ? 'common.no' : 'common.yes');
    case 'updated_at': case 'created_at': return formatDate(row[key], locale);
    case 'material_id': return itemName(row, locale) || `#${row.material_id}`;
    case 'alert_type': return translateEnum(t, 'replenishmentAlert', row.alert_type);
    default: return undefined;
  }
}

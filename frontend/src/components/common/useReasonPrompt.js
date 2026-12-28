import React, { useCallback, useRef, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import TextEntryDialog from './TextEntryDialog';

// Refusals that a written reason lifts, and the fields that carry it.
const REASON_FIELDS = {
  approval_override_reason_required: ['comment'],
  supplier_invoice_match_exception: ['override_reason'],
};
export const REASON_REQUIRED = 'approval_override_reason_required';

// A decision on a step that belongs to another role, or on an invoice that does not match, needs a written reason; the
// API says so when it is missing. This runs the decision, and only when it is refused for that asks and sends it again.
//   const { withReason, reasonDialog } = useReasonPrompt();
//   await withReason((extra) => send(path, 'POST', { decision: 'approve', ...extra }));
export default function useReasonPrompt() {
  const { t } = useLocale();
  const [asking, setAsking] = useState('');
  const answer = useRef(null);

  const settle = useCallback((value) => {
    setAsking('');
    const resolve = answer.current;
    answer.current = null;
    resolve?.(value);
  }, []);

  const withReason = useCallback(async (decide) => {
    const attempt = async (extra) => {
      try { return await decide(extra); }
      catch (error) {
        const code = error.code || error.message;
        const fields = REASON_FIELDS[code];
        if (!fields || fields.some((field) => extra[field])) throw error;
        const reason = await new Promise((resolve) => { answer.current = resolve; setAsking(code); });
        if (!reason) throw error;
        return attempt({ ...extra, ...Object.fromEntries(fields.map((field) => [field, reason])) });
      }
    };
    return attempt({});
  }, []);

  const reasonDialog = (
    <TextEntryDialog key={asking} open={Boolean(asking)} multiline title={t('common.dialogs.overrideReasonTitle')}
      label={asking && asking !== REASON_REQUIRED ? t(`errors.${asking}`) : t('common.dialogs.overrideReasonLabel')}
      validate={(value) => (value.length < 3 ? t('errors.approval_override_reason_required') : '')}
      onSubmit={settle} onCancel={() => settle(null)} />
  );
  return { withReason, reasonDialog };
}

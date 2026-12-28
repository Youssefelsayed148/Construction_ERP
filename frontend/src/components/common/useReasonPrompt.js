import React, { useCallback, useRef, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import TextEntryDialog from './TextEntryDialog';

export const REASON_REQUIRED = 'approval_override_reason_required';

// A decision on a step that belongs to another role needs a written reason; the API says so when it is missing. This runs
// the decision, and only when it is refused for that reason asks for one and sends the decision again with it.
//   const { withReason, reasonDialog } = useReasonPrompt();
//   await withReason((extra) => send(path, 'POST', { decision: 'approve', ...extra }));
export default function useReasonPrompt() {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const answer = useRef(null);

  const settle = useCallback((value) => {
    setOpen(false);
    const resolve = answer.current;
    answer.current = null;
    resolve?.(value);
  }, []);

  const withReason = useCallback(async (decide) => {
    try { return await decide({}); }
    catch (error) {
      if ((error.code || error.message) !== REASON_REQUIRED) throw error;
      const reason = await new Promise((resolve) => { answer.current = resolve; setOpen(true); });
      if (!reason) throw error;
      return decide({ comment: reason });
    }
  }, []);

  const reasonDialog = (
    <TextEntryDialog open={open} multiline title={t('common.dialogs.overrideReasonTitle')} label={t('common.dialogs.overrideReasonLabel')}
      validate={(value) => (value.length < 3 ? t('errors.approval_override_reason_required') : '')}
      onSubmit={settle} onCancel={() => settle(null)} />
  );
  return { withReason, reasonDialog };
}

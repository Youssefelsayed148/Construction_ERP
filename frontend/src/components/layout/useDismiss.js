import { useEffect } from 'react';

// Closes an open panel on a press outside it, when the focus moves out, and on Escape (`close(true)`: focus goes back).
export function useDismiss(ref, open, close) {
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (ref.current && !ref.current.contains(event.target)) close(false); };
    const escape = (event) => { if (event.key === 'Escape') close(true); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [ref, open, close]);
}

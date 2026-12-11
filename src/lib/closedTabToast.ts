import { t } from '../i18n/core';
import { toast } from './toast';

/** Tabs closed in a quick row (a whole group) share one toast and come back together. */
let streak = 0;

export function toastClosedTab(reopen: () => void): void {
  streak += 1;
  toast(streak > 1 ? t('toast.tabsClosed', { n: streak }) : t('toast.tabClosed'), {
    id: 'tab-closed',
    duration: 5000,
    action: {
      label: t('toast.restore'),
      run: () => {
        for (let i = streak; i > 0; i -= 1) reopen();
      },
    },
    onClose: () => {
      streak = 0;
    },
  });
}

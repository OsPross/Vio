import { t } from '../i18n/core';
import { toast } from './toast';

export function copyLinkWithToast(url: string, message = 'toast.linkCopied'): void {
  void navigator.clipboard.writeText(url).then(
    () => toast(t(message), { id: 'copied' }),
    () => toast(t('toast.copyFailed'), { id: 'copied' }),
  );
}

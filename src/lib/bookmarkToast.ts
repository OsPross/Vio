import { t } from '../i18n/core';
import { useStore } from '../store';
import { toast } from './toast';

type NewBookmark = Parameters<ReturnType<typeof useStore.getState>['addBookmark']>[0];

/** Add a bookmark and offer to undo (restores the one it replaced, if any). */
export function addBookmarkWithToast(bookmark: NewBookmark): string {
  const previous = useStore.getState().findBookmarkByUrl(bookmark.url);
  const id = useStore.getState().addBookmark(bookmark);
  toast(t('toast.bookmarked'), {
    id: 'bookmarked',
    duration: 5000,
    action: {
      label: t('toast.undo'),
      run: () => {
        useStore.getState().removeBookmark(id);
        if (previous) useStore.setState((s) => ({ bookmarks: [...s.bookmarks, previous] }));
      },
    },
  });
  return id;
}

const MARGIN = 8;

/**
 * Callback ref for fixed-position menus opened at the pointer: flips/clamps the menu so it
 * never runs past the window edge, and points transform-origin at the anchor corner so the
 * open animation grows from where the user clicked.
 */
export function fitMenu(el: HTMLElement | null): void {
  if (!el) return;
  // offset* ignore the running scale animation; style left/top hold the anchor point.
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const x = Number.parseFloat(el.style.left) || el.offsetLeft;
  const y = Number.parseFloat(el.style.top) || el.offsetTop;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = x;
  let top = y;
  let originX = 'left';
  let originY = 'top';
  if (x + w > vw - MARGIN) {
    left = x - w >= MARGIN ? x - w : Math.max(MARGIN, vw - MARGIN - w);
    originX = 'right';
  }
  if (y + h > vh - MARGIN) {
    top = y - h >= MARGIN ? y - h : Math.max(MARGIN, vh - MARGIN - h);
    originY = 'bottom';
  }
  if (left !== x) el.style.left = `${Math.round(left)}px`;
  if (top !== y) el.style.top = `${Math.round(top)}px`;
  el.style.transformOrigin = `${originY} ${originX}`;
}

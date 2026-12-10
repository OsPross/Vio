/** Motion presets — mirror the :root tokens in src/styles.css
 *  (--ease-out, --ease-spring, --dur-fast 120ms, --dur-panel 240ms). */

/** --ease-out: cubic-bezier(0.22, 1, 0.36, 1) — hovers, fades, exits */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_IOS = EASE_OUT;
/** --ease-spring: cubic-bezier(0.32, 0.72, 0, 1) — panels, popovers, views */
export const EASE_SPRING = [0.32, 0.72, 0, 1] as const;

/** Seconds (Motion / Framer API). */
export const DURATION = {
  fast: 0.12,
  panel: 0.24,
  viewIn: 0.24,
  viewOut: 0.14,
  section: 0.2,
  popup: 0.22,
  popupOut: 0.12,
  reduced: 0.06,
} as const;

export type MotionFlags = {
  perfReduceMotion?: boolean;
  uiMotion?: boolean;
};

export function isMotionOff(settings: MotionFlags): boolean {
  return Boolean(
    settings.perfReduceMotion ||
      !settings.uiMotion ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches),
  );
}

export function viewTransition(reduced: boolean) {
  const enterDur = reduced ? 0.08 : DURATION.viewIn;
  const exitDur = reduced ? 0.08 : DURATION.viewOut;
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.985 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: reduced
      ? { opacity: 0, transition: { duration: exitDur, ease: EASE_OUT } }
      : { opacity: 0, y: -4, scale: 0.99, transition: { duration: exitDur, ease: EASE_OUT } },
    transition: { duration: enterDur, ease: reduced ? EASE_OUT : EASE_SPRING },
  };
}

/** Tab strip: tabs grow in from their left edge and shrink away on close. */
export function tabTransition(reduced: boolean) {
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, scaleX: 0.85 },
    animate: { opacity: 1, scaleX: 1 },
    exit: reduced
      ? { opacity: 0, transition: { duration: DURATION.reduced, ease: EASE_OUT } }
      : { opacity: 0, scaleX: 0.85, transition: { duration: DURATION.fast, ease: EASE_OUT } },
    transition: { duration: reduced ? DURATION.reduced : DURATION.panel, ease: EASE_SPRING },
  };
}

export function sectionTransition(reduced: boolean) {
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0 },
    exit: {
      opacity: 0,
      y: reduced ? 0 : -2,
      transition: { duration: reduced ? 0.06 : DURATION.section * 0.85, ease: EASE_OUT },
    },
    transition: {
      duration: reduced ? 0.08 : DURATION.section,
      ease: EASE_OUT,
    },
  };
}

export function popupTransition(reduced: boolean) {
  const enterDur = reduced ? 0.08 : DURATION.popup;
  const exitDur = reduced ? 0.06 : DURATION.popupOut;
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 },
    animate: { opacity: 1, scale: 1, y: 0 },
    exit: reduced
      ? { opacity: 0, transition: { duration: exitDur, ease: EASE_OUT } }
      : { opacity: 0, scale: 0.96, y: -2, transition: { duration: exitDur, ease: EASE_OUT } },
    transition: { duration: enterDur, ease: reduced ? EASE_OUT : EASE_SPRING },
  };
}

/** Context menus: open and close like the ≡ menu (scale + fade from the anchor corner). */
export const MENU_MOTION = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1, transition: { duration: DURATION.popup, ease: EASE_SPRING } },
  exit: { opacity: 0, scale: 0.96, transition: { duration: DURATION.popupOut, ease: EASE_OUT } },
};

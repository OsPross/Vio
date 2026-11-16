import { isMotionOff } from '../lib/motionPresets';
import { useStore } from '../store';

/**
 * Reduced-motion flag as a narrow store selector. Components that subscribed to the
 * whole `settings` object only for this re-rendered on every settings change.
 */
export function useMotionOff(): boolean {
  return useStore((s) => isMotionOff(s.settings));
}

/** Limit a decorative renderer without losing the fractional vsync remainder.
 * Returns elapsed seconds only when a frame is due. Missed frames are skipped;
 * resuming a hidden tab never runs a burst of catch-up renders. */
export function createFramePacer(fps: number, maxDelta = 0.05) {
  if (!(fps > 0 && Number.isFinite(fps) && maxDelta > 0 && Number.isFinite(maxDelta)))
    throw new Error('Invalid frame pacing');
  const interval = 1000 / fps,
    tolerance = 0.5;
  let due: number | undefined, last: number | undefined;
  return {
    reset() {
      due = last = undefined;
    },
    tick(now: number): number | undefined {
      if (due !== undefined && now + tolerance < due) return;
      const dt = last === undefined ? 0 : Math.min(maxDelta, Math.max(0, (now - last) / 1000));
      due =
        due === undefined
          ? now + interval
          : due + Math.max(1, Math.floor((now + tolerance - due) / interval) + 1) * interval;
      last = now;
      return dt;
    },
  };
}

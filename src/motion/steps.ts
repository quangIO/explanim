/** Register a router stop, reserving a tiny interval for callback-only beats.
 * The prefix is the deck router's protocol. Callers own step order and content.
 */
export function addStep(
  timeline: gsap.core.Timeline,
  index: number,
  at = timeline.duration(),
): void {
  if (!Number.isInteger(index) || index < 0)
    throw new Error('Step index must be a nonnegative integer');
  if (!Number.isFinite(at) || at < 0) throw new Error('Step time must be finite and nonnegative');
  const name = `step${index}`;
  if (name in timeline.labels) throw new Error(`Duplicate step: ${name}`);
  const previous = timeline.labels[`step${index - 1}`];
  if (previous !== undefined && at <= previous) throw new Error('Step times must increase');
  timeline.addLabel(name, at);
  timeline.to({}, { duration: 0.001 }, Math.max(at, timeline.duration()));
}

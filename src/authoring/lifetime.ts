import type { OwnResource } from './sceneMotion.js';

/** One setup and its resources. Late registrations are released immediately. */
export function createLifetime(id: string) {
  const controller = new AbortController();
  const cleanup: Array<() => void> = [];
  const owned = new WeakSet<object>();
  const onCleanup = (release: () => void) => {
    if (controller.signal.aborted) release();
    else cleanup.push(release);
  };
  const own: OwnResource = (resource) => {
    if (!owned.has(resource)) {
      owned.add(resource);
      onCleanup(() => resource.destroy());
    }
    return resource;
  };
  function close() {
    if (controller.signal.aborted) return;
    controller.abort();
    const errors: unknown[] = [];
    while (cleanup.length) {
      try {
        cleanup.pop()!();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, `Could not dispose slide ${id}`);
  }
  return { signal: controller.signal, own, onCleanup, close };
}

import { resolveStageSize, setStageSize, type StageSize } from '../core/size.js';

/** One resize owner for every layer of a deck, including embedded previews. */
export function fitStage(mount: HTMLElement, dimensions?: Partial<StageSize>) {
  const size = resolveStageSize(dimensions);
  const resetSize = setStageSize(mount, size);
  const previous = mount.style.getPropertyValue('--fit');
  const priority = mount.style.getPropertyPriority('--fit');
  const fit = () => {
    const scale = Math.min(mount.clientWidth / size.width, mount.clientHeight / size.height);
    // Newly mounted media/overlay layers inherit the same scale immediately.
    mount.style.setProperty('--fit', String(scale));
  };
  const observer = new ResizeObserver(fit);
  observer.observe(mount);
  fit();
  return () => {
    observer.disconnect();
    mount.style.setProperty('--fit', previous, priority);
    resetSize();
  };
}

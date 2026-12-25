export interface RevealOptions {
  duration?: number;
  at?: gsap.Position;
  reduced?: boolean;
  ease?: string;
}

/** Only for new supporting content. Hide now, not when a delayed tween starts:
 * that prevents an incoming item from flashing before its scheduled entrance.
 * Existing facts should move, dim, or retire after use instead.
 */
export function reveal(
  timeline: gsap.core.Timeline,
  element: HTMLElement | SVGElement,
  options: RevealOptions = {},
) {
  element.style.opacity = '0';
  return timeline.to(
    element,
    {
      opacity: 1,
      duration: options.reduced ? 0.001 : (options.duration ?? 0.32),
      ease: options.ease ?? 'power1.out',
    },
    options.at,
  );
}

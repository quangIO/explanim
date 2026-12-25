/** Owns only the host's content, never its visibility or position. Give one
 * binding exclusive ownership of a host; replacing that host ends its lifetime.
 */
export function bindContent<T>(
  host: Element,
  format: (value: T) => string,
  mode: 'text' | 'html' = 'text',
) {
  let initialized = false,
    previous: T | undefined,
    content: string | undefined;
  return {
    update(value: T): void {
      if (initialized && Object.is(value, previous)) return;
      const next = format(value);
      if (!initialized || next !== content) {
        if (mode === 'text') host.textContent = next;
        else host.innerHTML = next; // trusted, authored markup only
      }
      previous = value;
      content = next;
      initialized = true;
    },
  };
}

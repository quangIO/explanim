import { mathFrame } from './motion.js';

export const fraction = (numerator: string, denominator: string) =>
  String.raw`\frac{${numerator}}{${denominator}}`;

/** Declare the spelling of each semantic occurrence once. Repeated glyphs
 * with different roles need different keys (e.g. numerator/denominator scale).
 * This describes authored algebra; it does not infer or prove equivalence.
 */
export function defineMathTerms<Key extends string>(definitions: Record<Key, string>) {
  type Writer = ((key: Key) => string) & {
    cancel: (key: Key) => string;
    group: (key: string, content: string) => string;
  };
  return {
    frame(build: (term: Writer) => string) {
      return mathFrame((mark) => {
        const used = new Set<string>();
        const keyed = (key: string, tex: string) => {
          if (used.has(key))
            throw new Error(`Repeated semantic occurrence: ${key}; give copies distinct keys`);
          used.add(key);
          return mark(key, tex);
        };
        const term = ((key: Key) => {
          if (!Object.hasOwn(definitions, key)) throw new Error(`Unknown math term: ${key}`);
          return keyed(key, definitions[key]);
        }) as Writer;
        term.cancel = (key) => String.raw`\cancel{${term(key)}}`;
        term.group = keyed;
        return build(term);
      });
    },
  };
}

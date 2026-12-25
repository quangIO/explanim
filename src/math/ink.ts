/** Optical weights in MathJax's 1000-unit glyph space. */
export const mathInk = { normal: 8, diagram: 14, emphasis: 20 } as const;

/** Emphasize authored TeX without changing its mathematical font variant. */
export const mathEmphasis = (tex: string) => String.raw`\data{math-emphasis=strong}{${tex}}`;

import { describe, expect, it } from 'vitest';
import { mathEmphasis } from '../src/math/ink.js';
import { math } from '../src/math/render.js';

describe('optical math emphasis', () => {
  it('keeps glyph outlines and layout metrics while adding ink', () => {
    const plain = math(String.raw`\hat X=\frac{D-T}{S}`);
    const strong = math(mathEmphasis(String.raw`\hat X=\frac{D-T}{S}`));
    const paths = (svg: string) => [...svg.matchAll(/<path\b[^>]*\bd="([^"]*)"/g)].map((m) => m[1]);
    expect(paths(strong)).toEqual(paths(plain));
    expect(paths(strong).length).toBeGreaterThan(0);
    expect(strong.match(/viewBox="([^"]*)"/)?.[1]).toBe(plain.match(/viewBox="([^"]*)"/)?.[1]);
    expect(strong).toContain('stroke-width="20"');
    expect(plain).toContain('stroke-width="8"');
  });
});

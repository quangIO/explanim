// Copyright 2026 The Explanim Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { h } from '../core/dom.js';
import type { Rect } from '../core/geom.js';
import type { MountCtx } from '../core/types.js';
import { applyCarry, toneVar, type Carry, type Tone } from './handle.js';

export type CodeLanguage =
  | 'ts'
  | 'tsx'
  | 'js'
  | 'jsx'
  | 'py'
  | 'go'
  | 'rs'
  | 'c'
  | 'cpp'
  | 'java'
  | 'sh'
  | 'json'
  | 'sql'
  | 'plain';

export type TokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'number'
  | 'comment'
  | 'type'
  | 'fn'
  | 'operator';

export interface CodeToken {
  readonly kind: TokenKind;
  readonly text: string;
}

export interface DiffEntry {
  readonly kind: 'same' | 'added' | 'removed';
  readonly text: string;
  readonly beforeLine?: number;
  readonly afterLine?: number;
}

interface Grammar {
  keywords: Set<string>;
  lineComment?: string;
  blockComment?: boolean;
}

const words = (list: string) => new Set(list.split(' '));
const JS_KEYWORDS = words(
  'async await break case catch class const continue debugger default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private protected public readonly return static super switch this throw true try type typeof undefined var void while with yield as satisfies keyof infer',
);
const GRAMMARS: Partial<Record<CodeLanguage, Grammar>> = {
  ts: { keywords: JS_KEYWORDS, lineComment: '//', blockComment: true },
  tsx: { keywords: JS_KEYWORDS, lineComment: '//', blockComment: true },
  js: { keywords: JS_KEYWORDS, lineComment: '//', blockComment: true },
  jsx: { keywords: JS_KEYWORDS, lineComment: '//', blockComment: true },
  py: {
    keywords: words(
      'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case',
    ),
    lineComment: '#',
  },
  go: {
    keywords: words(
      'break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var',
    ),
    lineComment: '//',
    blockComment: true,
  },
  rs: {
    keywords: words(
      'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
    ),
    lineComment: '//',
    blockComment: true,
  },
  c: {
    keywords: words(
      'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while NULL true false',
    ),
    lineComment: '//',
    blockComment: true,
  },
  cpp: {
    keywords: words(
      'alignas alignof auto bool break case catch char class const constexpr continue default delete do double else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept nullptr operator private protected public return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while override final',
    ),
    lineComment: '//',
    blockComment: true,
  },
  java: {
    keywords: words(
      'abstract boolean break byte case catch char class const continue default do double else enum extends false final finally float for if implements import instanceof int interface long native new null package private protected public record return sealed short static super switch synchronized this throw throws true try var void volatile while yields',
    ),
    lineComment: '//',
    blockComment: true,
  },
  sh: {
    keywords: words(
      'if then else elif fi case esac for select while until do done in function time export local readonly return exit set unset true false',
    ),
    lineComment: '#',
  },
  json: { keywords: words('true false null') },
  sql: {
    keywords: words(
      'select from where join left right inner outer on group by order asc desc limit offset insert into values update set delete create table drop alter as and or not in is null like union all distinct having case when then else end with over partition true false',
    ),
    lineComment: '--',
    blockComment: true,
  },
};

/** Tokenize a source string into per-line syntax tokens with zero external dependencies. */
export function tokenizeCode(code: string, language: CodeLanguage = 'plain'): CodeToken[][] {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const grammar = GRAMMARS[language];
  if (!grammar) return lines.map((line) => (line ? [{ kind: 'plain', text: line }] : []));

  const out: CodeToken[][] = [];
  let inBlock = false;
  for (const line of lines) {
    const tokens: CodeToken[] = [];
    const push = (kind: TokenKind, text: string) => {
      if (!text) return;
      const last = tokens.at(-1);
      if (last && last.kind === kind) tokens[tokens.length - 1] = { kind, text: last.text + text };
      else tokens.push({ kind, text });
    };
    let i = 0;
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf('*/', i);
        if (end < 0) {
          push('comment', line.slice(i));
          break;
        }
        push('comment', line.slice(i, end + 2));
        i = end + 2;
        inBlock = false;
        continue;
      }
      const ch = line[i];
      if (grammar.lineComment && line.startsWith(grammar.lineComment, i)) {
        push('comment', line.slice(i));
        break;
      }
      if (grammar.blockComment && line.startsWith('/*', i)) {
        const end = line.indexOf('*/', i + 2);
        if (end < 0) {
          push('comment', line.slice(i));
          inBlock = true;
          break;
        }
        push('comment', line.slice(i, end + 2));
        i = end + 2;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        let j = i + 1;
        while (j < line.length) {
          if (line[j] === '\\') j += 2;
          else if (line[j] === ch) {
            j++;
            break;
          } else j++;
        }
        push('string', line.slice(i, j));
        i = j;
        continue;
      }
      if (/\d/.test(ch)) {
        const match = /^(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?)/.exec(
          line.slice(i),
        )!;
        push('number', match[0]);
        i += match[0].length;
        continue;
      }
      if (/[A-Za-z_$]/.test(ch)) {
        const match = /^[A-Za-z_$\d]+/.exec(line.slice(i))!;
        const word = match[0];
        const lookup = language === 'sql' ? word.toLowerCase() : word;
        if (grammar.keywords.has(lookup)) push('keyword', word);
        else if (/^[A-Z]/.test(word) && /[a-z]/.test(word)) push('type', word);
        else if (line[i + word.length] === '(') push('fn', word);
        else push('plain', word);
        i += word.length;
        continue;
      }
      if (/[=<>!+\-*/%&|^~?:]/.test(ch)) {
        push('operator', ch);
        i++;
        continue;
      }
      push('plain', ch);
      i++;
    }
    out.push(tokens);
  }
  return out;
}

/** Compute an ordered line diff between two snippets using longest common subsequence. */
export function diffLines(before: string, after: string): DiffEntry[] {
  const a = before.replace(/\r\n?/g, '\n').split('\n');
  const b = after.replace(/\r\n?/g, '\n').split('\n');
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const result: DiffEntry[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      result.push({ kind: 'same', text: a[i], beforeLine: i + 1, afterLine: j + 1 });
      i++;
      j++;
    } else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) {
      result.push({ kind: 'removed', text: a[i], beforeLine: i + 1 });
      i++;
    } else {
      result.push({ kind: 'added', text: b[j], afterLine: j + 1 });
      j++;
    }
  }
  return result;
}

export interface CodeLineMarks {
  /** 1-based line numbers to keep bright; all others dim. Pass `null` to show every line equally. */
  focus?: readonly number[] | null;
  added?: readonly number[];
  removed?: readonly number[];
  highlight?: Readonly<Record<number, Tone>>;
}

export interface CodeBlockOptions extends CodeLineMarks {
  code: string | readonly string[];
  language?: CodeLanguage;
  title?: string;
  lineNumbers?: boolean;
  startLine?: number;
  fontSize?: number;
  lineHeight?: number;
  dimOpacity?: number;
  carry?: Carry;
  /** Keep fixed to the viewport when the in-scene camera moves. Defaults to false (follows world). */
  fixed?: boolean;
}

export interface CodeBlock {
  readonly element: HTMLDivElement;
  /** Return the rendered row for a 1-based display line number (usable as an arrow target). */
  line(number: number): HTMLDivElement | undefined;
  /** Update highlighted/focused/diff markers without re-tokenizing. */
  setMarks(marks: CodeLineMarks): void;
  /** Shorthand for focusing a subset of lines (or `null` to restore all). */
  setFocus(lines: readonly number[] | null): void;
  /** Replace the displayed code and optional line marks. */
  setCode(code: string | readonly string[], marks?: CodeLineMarks): void;
  /** Render a unified diff between `before` and `after` with added/removed highlights. */
  setDiff(before: string, after: string, marks?: Pick<CodeLineMarks, 'focus' | 'highlight'>): void;
  destroy(): void;
}

const normalize = (code: string | readonly string[]) =>
  Array.isArray(code) ? code.join('\n') : (code as string);

/** A syntax-highlighted, multi-line code block rendered in the DOM layer with line focus and diff. */
export function createCodeBlock(
  stage: MountCtx,
  { x, y, w }: Rect,
  options: CodeBlockOptions,
): CodeBlock {
  const {
    language = 'plain',
    title,
    lineNumbers = true,
    startLine = 1,
    fontSize = 18,
    lineHeight = 1.45,
    dimOpacity = 0.34,
    carry,
    fixed = false,
  } = options;

  const root = h('div', { class: 'story-code' });
  Object.assign(root.style, {
    left: `${x}px`,
    top: `${y}px`,
    width: `${w}px`,
    fontSize: `${fontSize}px`,
    lineHeight: String(lineHeight),
  });
  root.style.setProperty('--code-dim', String(dimOpacity));
  if (!fixed) root.dataset.camera = 'world';
  if (carry) applyCarry(root, carry);
  if (title) root.append(h('div', { class: 'story-code-title' }, title));
  const body = h('div', { class: 'story-code-body' });
  body.dataset.auditIgnore = 'raw-math dot-separator em-dash';
  root.append(body);
  stage.dom.append(root);

  const rows = new Map<number, HTMLDivElement>();
  let currentMarks: CodeLineMarks = {
    focus: options.focus,
    added: options.added,
    removed: options.removed,
    highlight: options.highlight,
  };

  const applyMarks = (marks: CodeLineMarks) => {
    currentMarks = { ...currentMarks, ...marks };
    const focused = currentMarks.focus ? new Set(currentMarks.focus) : null;
    const added = new Set(currentMarks.added ?? []);
    const removed = new Set(currentMarks.removed ?? []);
    const highlight = currentMarks.highlight ?? {};
    for (const [num, row] of rows) {
      if (focused && !focused.has(num)) {
        row.dataset.dim = 'true';
        row.dataset.auditIgnore = 'contrast';
      } else {
        delete row.dataset.dim;
        delete row.dataset.auditIgnore;
      }
      if (added.has(num)) row.dataset.diff = 'added';
      else if (removed.has(num)) row.dataset.diff = 'removed';
      else delete row.dataset.diff;
      const tone = highlight[num];
      if (tone && tone !== 'none') {
        row.dataset.highlight = '';
        row.style.setProperty('--highlight', toneVar(tone));
      } else {
        delete row.dataset.highlight;
        row.style.removeProperty('--highlight');
      }
    }
  };

  const renderLines = (
    entries: readonly { number: number; prefix?: string; tokens: readonly CodeToken[] }[],
  ) => {
    body.replaceChildren();
    rows.clear();
    const maxNum = entries.reduce((m, e) => Math.max(m, e.number), startLine);
    const hasPrefix = entries.some((e) => Boolean(e.prefix));
    root.style.setProperty(
      '--code-gutter',
      `${Math.max(2, String(maxNum).length) + (hasPrefix ? 1.4 : 0.6)}ch`,
    );
    for (const entry of entries) {
      const row = h('div', { class: 'story-code-line' });
      row.dataset.line = String(entry.number);
      if (lineNumbers) {
        row.append(h('span', { class: 'story-code-num' }, `${entry.prefix ?? ''}${entry.number}`));
      }
      const text = h('span', { class: 'story-code-text' });
      if (!entry.tokens.length) {
        text.textContent = ' ';
      } else {
        for (const tok of entry.tokens) {
          if (tok.kind === 'plain') text.append(tok.text);
          else text.append(h('span', { class: `tok-${tok.kind}` }, tok.text));
        }
      }
      row.append(text);
      body.append(row);
      rows.set(entry.number, row);
    }
  };

  const setCode = (code: string | readonly string[], marks?: CodeLineMarks) => {
    const tokenized = tokenizeCode(normalize(code), language);
    renderLines(tokenized.map((tokens, i) => ({ number: startLine + i, tokens })));
    currentMarks = {};
    applyMarks(marks ?? {});
  };

  const setDiff = (
    before: string,
    after: string,
    marks?: Pick<CodeLineMarks, 'focus' | 'highlight'>,
  ) => {
    const entries = diffLines(before, after);
    const tokenized = tokenizeCode(entries.map((e) => e.text).join('\n'), language);
    const added: number[] = [];
    const removed: number[] = [];
    renderLines(
      entries.map((entry, i) => {
        const number = startLine + i;
        if (entry.kind === 'added') added.push(number);
        if (entry.kind === 'removed') removed.push(number);
        return {
          number,
          prefix: entry.kind === 'added' ? '+' : entry.kind === 'removed' ? '-' : ' ',
          tokens: tokenized[i],
        };
      }),
    );
    currentMarks = {};
    applyMarks({ ...marks, added, removed });
  };

  setCode(options.code, {
    focus: options.focus,
    added: options.added,
    removed: options.removed,
    highlight: options.highlight,
  });

  return {
    element: root,
    line: (number) => rows.get(number),
    setMarks: applyMarks,
    setFocus: (lines) => applyMarks({ focus: lines }),
    setCode,
    setDiff,
    destroy: () => root.remove(),
  };
}

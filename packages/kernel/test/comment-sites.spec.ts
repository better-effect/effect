import { describe, expect, it } from '@rstest/core';
import { commentSitesOf } from './support/comment-sites.ts';
import type { CommentSite } from './support/comment-sites.ts';
import { kernelSources } from './support/raw-sites.ts';

const SAMPLE_FILE = 'src/sample.ts';
const SUMMARY = 'What this export is.';
const SEE = '@see https://example.invalid/page';
const DECLARATION = 'export const a = 1;';
const SWEPT_FILES: readonly string[] = [
  'src/internal/context.ts',
  'src/outcome.ts',
  'src/internal/fail-signal.ts',
];

const sitesOf = (text: string): readonly CommentSite[] => commentSitesOf(SAMPLE_FILE, text);

const docBlock = (...lines: readonly string[]): string =>
  ['/**', ...lines.map((line) => ` * ${line}`), ' */', DECLARATION].join('\n');

const LINE_COMMENTS: readonly (readonly [string, string])[] = [
  ['above a declaration', `// a note\n${DECLARATION}`],
  ['after a statement', `${DECLARATION} // a note`],
  ['before a closing brace', 'export function f(): void {\n  g();\n  // a note\n}'],
  ['at the end of the file', `${DECLARATION}\n// a note\n`],
];

const BLOCK_COMMENTS: readonly (readonly [string, string])[] = [
  ['above a declaration', `/* a note */\n${DECLARATION}`],
  ['between two arguments', 'run(first, /* a note */ second);'],
  ['inside an empty body', 'export function f(): void { /* a note */ }'],
];

const UNREASONED: readonly (readonly [string, string])[] = [
  ['with no reason mark', `// eslint-disable-next-line no-var\n${DECLARATION}`],
  ['with an empty reason', `// oxlint-disable-next-line no-var --\n${DECLARATION}`],
];

const LITERALS: readonly (readonly [string, string])[] = [
  ['a string', "export const s = 'https://example.invalid // not a note';"],
  ['a template', 'export const s = `before // ${first} /* not a note */ after`;'],
  ['a regular expression', 'export const r = /\\/\\/.*\\/\\*/u;'],
];

describe('comment sites', () => {
  for (const [label, text] of LINE_COMMENTS) {
    it(`[regression] [KC-01] a line comment ${label} is a site`, () => {
      expect(sitesOf(text)).toHaveLength(1);
    });
  }

  for (const [label, text] of BLOCK_COMMENTS) {
    it(`[regression] [KC-02] a block comment ${label} is a site`, () => {
      expect(sitesOf(text)).toHaveLength(1);
    });
  }

  it('[regression] [KC-03] a doc block with no @see link is a site', () => {
    expect(sitesOf(docBlock(SUMMARY, '@internal'))).toHaveLength(1);
    expect(sitesOf(`/** ${SUMMARY} */\n${DECLARATION}`)).toHaveLength(1);
  });

  it('[regression] [KC-03] a doc block with two @see links is a site', () => {
    expect(sitesOf(docBlock(SUMMARY, SEE, SEE))).toHaveLength(1);
  });

  it('[regression] [KC-03] a doc block with more text than one summary line is a site', () => {
    expect(sitesOf(docBlock(SUMMARY, 'More about it.', SEE))).toHaveLength(1);
    expect(sitesOf(docBlock('@example run()', SEE))).toHaveLength(1);
  });

  it('[regression] [KC-04] a doc block with one summary line, @internal and one @see link is not a site', () => {
    expect(sitesOf(docBlock(SUMMARY, '@internal', SEE))).toStrictEqual([]);
    expect(sitesOf(docBlock(SUMMARY, '@deprecated use another export', SEE))).toStrictEqual([]);
  });

  it('[regression] [KC-05] a disable directive with a reason and a workaround link are not sites', () => {
    const text = [
      '/* eslint-disable no-var -- the host needs it */',
      '// oxlint-disable-next-line no-var -- the host needs it',
      '// workaround: https://example.invalid/bug',
      DECLARATION,
      '/* eslint-enable no-var */',
    ].join('\n');
    expect(sitesOf(text)).toStrictEqual([]);
  });

  for (const [label, text] of UNREASONED) {
    it(`[regression] [KC-05] a disable directive ${label} is a site`, () => {
      expect(sitesOf(text)).toHaveLength(1);
    });
  }

  for (const [label, text] of LITERALS) {
    it(`[regression] [KC-06] a slash pair inside ${label} is not a site`, () => {
      expect(sitesOf(text)).toStrictEqual([]);
    });
  }

  it('[regression] [KC-07] the site names the line where the comment starts', () => {
    const text = `${DECLARATION}\n\n/* first\n   second */\nexport const b = 2; // last`;
    expect(sitesOf(text)).toStrictEqual([
      { file: SAMPLE_FILE, line: 3 },
      { file: SAMPLE_FILE, line: 5 },
    ]);
  });
});

describe('swept kernel files', () => {
  for (const file of SWEPT_FILES) {
    it(`[new] [KC-08] ${file} holds no comment site`, () => {
      const source = kernelSources().find((candidate) => candidate.file === file);
      expect(source?.file).toBe(file);
      expect(commentSitesOf(file, source?.text ?? '')).toStrictEqual([]);
    });
  }
});

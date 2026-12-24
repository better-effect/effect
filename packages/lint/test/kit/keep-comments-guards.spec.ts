import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../../src/lint.plugin.ts';
import { eslintPluginOf } from '../harness.ts';
import {
  SAME_LINE_BLOCK,
  TSX,
  commentValues,
  editingProbe,
  fixed,
  outcome,
  probe,
  replacing,
  untouched,
} from './keep-comments-support.ts';

interface ImportReport {
  readonly messageId: string | undefined;
  readonly fixable: boolean;
}

interface Migrated {
  readonly output: string;
  readonly reports: readonly ImportReport[];
}

const REMAINING = "const wrong: number = 'text';";
const FILE_PRAGMAS: readonly string[] = [
  '// @ts-nocheck',
  '/// <reference types="node" />',
  '/* @jsxImportSource preact */',
];
const TYPESCRIPT_SPACES: readonly string[] = ['\u200B', '\u0085'];

const importHolding = (comment: string): string =>
  `import { ${comment}\n  pipe } from 'effect';\n${REMAINING}`;

const withheld = (code: string): Migrated => ({
  output: code,
  reports: [{ messageId: 'autoRemoveSpecifier', fixable: false }],
});

const applied = (output: string): Migrated => ({ output, reports: [] });

function migrated(code: string): Migrated {
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { be: eslintPluginOf(plugin) },
    rules: { 'be/migrate-imports': 'error' },
  };
  const { output, messages } = new Linter().verifyAndFix(code, config, 'file.ts');
  return {
    output,
    reports: messages.map(({ messageId, fix }) => ({ messageId, fixable: fix !== undefined })),
  };
}

describe('guards of keepingComments', () => {
  it('[KM-41] [regression] withholds fix and suggestion for a multiline comment after a same-line directive', () => {
    const code = `missing(); ${SAME_LINE_BLOCK} old(1 /* first\n  second */);`;
    const write = replacing('next(1)');
    const rule = probe({ fix: write, offers: [write] });
    expect(outcome(rule, code, { directivesChecked: true })).toStrictEqual(untouched(code));
  });

  it('[KM-42] [regression] withholds two touching edits that together open a comment', () => {
    const code = 'const q = total /old(x /* note */);';
    const rule = editingProbe(
      { target: 'old(', write: '' },
      { target: 'x /* note */)', write: '/* note */ x' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-43] [regression] withholds two touching edits that remove the line break after a line comment', () => {
    const code = 'old(/* note */ a,\n  b); done();';
    const rule = editingProbe(
      { target: 'old(/* note */ a,', write: 'next(a, /* note */ b) // why' },
      { target: '\n  b)', write: '' },
    );
    expect(outcome(rule, code)).toStrictEqual(untouched(code));
  });

  it('[KM-44] [regression] withholds an edit that ends inside a tag or inside JSX text', () => {
    const code = 'const view = old(/* note */ x, <p>text</p>);';
    const rules = ['<p', '<p>te'].map((cut) =>
      editingProbe({ target: `old(/* note */ x, ${cut}`, write: `next(/* note */ x, ${cut}` }),
    );
    expect(rules.map((rule) => outcome(rule, code, { filename: TSX }))).toStrictEqual(
      rules.map(() => untouched(code)),
    );
  });

  it('[KM-45] [regression] applies an edit that ends where a complete element ends', () => {
    const rule = editingProbe({ target: 'old(/* note */ x, <p>text</p>', write: 'next(x' });
    const outputs = [
      'const view = old(/* note */ x, <p>text</p>);',
      'const view = <a>{old(/* note */ x, <p>text</p>)}</a>;',
    ].map((code) => fixed(rule, code, { filename: TSX }).output);
    expect(outputs).toStrictEqual([
      '/* note */ const view = next(x);',
      '/* note */ const view = <a>{next(x)}</a>;',
    ]);
    expect(outputs.map((output) => commentValues(output, TSX))).toStrictEqual([
      [' note '],
      [' note '],
    ]);
  });

  it('[KM-46] [regression] withholds an import fix that would switch on an inert file pragma', () => {
    const codes = FILE_PRAGMAS.map(importHolding);
    expect(codes.map(migrated)).toStrictEqual(codes.map(withheld));
  });

  it('[KM-47] [regression] applies an import fix for an ordinary comment or a working pragma', () => {
    const ordinary = ['// why', '/* why */'].map(importHolding);
    const working = FILE_PRAGMAS.map(
      (pragma) => `${pragma}\nimport { /* why */ pipe } from 'effect';\n${REMAINING}`,
    );
    expect([...ordinary, ...working].map(migrated)).toStrictEqual([
      applied(`// why\n${REMAINING}`),
      applied(`/* why */ ${REMAINING}`),
      ...FILE_PRAGMAS.map((pragma) => applied(`${pragma}\n/* why */ ${REMAINING}`)),
    ]);
  });

  it('[KM-48] [regression] withholds an inert pragma after a space that only TypeScript skips', () => {
    const codes = TYPESCRIPT_SPACES.map((space) => `${space}${importHolding('// @ts-nocheck')}`);
    expect(codes.map(migrated)).toStrictEqual(codes.map(withheld));
  });

  it('[KM-49] [regression] keeps an ordinary comment after a space that only TypeScript skips', () => {
    const codes = TYPESCRIPT_SPACES.map((space) => `${space}${importHolding('// why')}`);
    expect(codes.map(migrated)).toStrictEqual(
      TYPESCRIPT_SPACES.map((space) => applied(`${space}// why\n${REMAINING}`)),
    );
  });
});

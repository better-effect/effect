import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import type { SourceCode } from '@oxlint/plugins';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { commentFreeText } from '../../src/kit/comment-free-text.ts';
import { eslintPluginOf } from '../harness.ts';

function sourceOf(code: string): SourceCode {
  const seen: SourceCode[] = [];
  const reader = defineRule({
    meta: { type: 'suggestion', schema: [] },
    createOnce: (context) => ({
      Program: () => {
        seen.push(context.sourceCode);
      },
    }),
  });
  const plugin = eslintCompatPlugin({ meta: { name: 'probe' }, rules: { reader } });
  new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { probe: eslintPluginOf(plugin) },
        rules: { 'probe/reader': 'error' },
      },
    ],
    'file.ts',
  );
  const [found] = seen;
  assert(found !== undefined, 'the code of the case does not parse');
  return found;
}

function textOf(code: string, part: string): string {
  const start = code.indexOf(part);
  assert(start >= 0, 'the code of the case does not hold the range');
  return commentFreeText(sourceOf(code), [start, start + part.length]);
}

describe('the source text of a range without its comments', () => {
  it('[CFT-01] gives the source text of a range that holds no comment', () => {
    expect(textOf('type K = keyof Db;', 'keyof Db')).toBe('keyof Db');
  });

  it('[CFT-02] writes one space in place of a block comment', () => {
    expect(textOf('type K = keyof/* c */Db;', 'keyof/* c */Db')).toBe('keyof Db');
  });

  it('[CFT-03] removes a line comment and keeps its line break', () => {
    expect(textOf('const v = result.// c\ndefect;', 'result.// c\ndefect')).toBe('result.\ndefect');
  });

  it('[CFT-04] leaves a comment that reaches over an end of the range', () => {
    const code = 'const v = a /* left */ + b /* right */;';
    expect(textOf(code, 'ft */ + b /* rig')).toBe('ft */ + b /* rig');
  });

  it('[CFT-05] keeps two slashes inside a string literal', () => {
    const code = "const url = 'http://host' + path;";
    expect(textOf(code, "'http://host' + path")).toBe("'http://host' + path");
  });

  it('[CFT-06] writes one line break in place of a block comment over two lines', () => {
    expect(textOf('const v = a/* c\nd */b;', 'a/* c\nd */b')).toBe('a\nb');
  });
});

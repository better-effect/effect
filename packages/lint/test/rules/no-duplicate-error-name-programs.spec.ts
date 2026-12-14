import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import type { Linter } from 'eslint';
import { duplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';
import { lintSources, programOfFiles, writeSource } from '../support/programs.ts';
import type { Source } from '../support/programs.ts';

let root = '';

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'be-programs-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const declaring = (file: string, name: string): Source => ({
  file,
  code: [
    "import { NamedError } from '@better-effect/core';",
    `export class ${name} extends NamedError('Shared')<{}> {}`,
  ].join('\n'),
});

const idsOf = (rows: readonly (readonly Linter.LintMessage[])[]): string[][] =>
  rows.map((messages) => messages.map((message) => message.messageId ?? ''));

function lintAcross(
  sources: readonly Source[],
  split: boolean,
  options: readonly unknown[],
): string[][] {
  const written = sources.map((source) => writeSource(root, source));
  const programs = split
    ? written.map((source) => programOfFiles([source.file]))
    : [programOfFiles(written.map((source) => source.file))];
  const indexOf = new Map(written.map((source, index) => [source.file, index]));
  return idsOf(
    lintSources(
      duplicateErrorNameRule(),
      root,
      written,
      options,
      (source) => programs[split ? (indexOf.get(source.file) ?? 0) : 0],
    ),
  );
}

describe('no-duplicate-error-name per program', () => {
  const pair = [declaring('src/a.ts', 'One'), declaring('src/b.ts', 'Two')];

  it('[PG-01] a name declared in one program is not reported in another program', () => {
    expect(lintAcross(pair, true, [])).toStrictEqual([[], []]);
  });

  it('[PG-02] [regression] a name declared twice in one program is reported in the later file', () => {
    expect(lintAcross(pair, false, [])).toStrictEqual([[], ['duplicateTag']]);
  });

  it('[PG-03] scope workspace spans the files of one program and not several', () => {
    expect(lintAcross(pair, true, [{ scope: 'workspace' }])).toStrictEqual([[], []]);
    expect(lintAcross(pair, false, [{ scope: 'workspace' }])).toStrictEqual([[], ['duplicateTag']]);
  });

  it('[PG-04] [regression] a host with no program keeps one registry per rule object and does not crash', () => {
    const written = pair.map((source) => writeSource(root, source));
    const rule = duplicateErrorNameRule();
    const rows = idsOf(lintSources(rule, root, written, [], () => undefined));
    expect(rows).toStrictEqual([[], ['duplicateTag']]);
    const fresh = idsOf(
      lintSources(duplicateErrorNameRule(), root, written.slice(1), [], () => undefined),
    );
    expect(fresh).toStrictEqual([[]]);
  });
});

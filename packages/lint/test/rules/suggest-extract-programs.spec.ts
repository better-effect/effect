import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { createSuggestExtractRule } from '../../src/rules/suggest-extract.ts';
import { lintSources, programOfFiles, writeSource } from '../support/programs.ts';
import type { Source } from '../support/programs.ts';

let root = '';

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'be-extract-programs-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const copies = (file: string, count: number): Source => ({
  file,
  code: [
    "import { timeout } from '@better-effect/core';",
    'declare const target: never;',
    ...Array.from(
      { length: count },
      (_unused, index) => `export const copy${String(index)} = timeout(target, 9_200);`,
    ),
  ].join('\n'),
});

function lintAcross(split: boolean): string[][] {
  const written = [copies('src/a.ts', 2), copies('src/b.ts', 1)].map((source) =>
    writeSource(root, source),
  );
  const programs = split
    ? written.map((source) => programOfFiles([source.file]))
    : [programOfFiles(written.map((source) => source.file))];
  const rows = lintSources(
    createSuggestExtractRule(),
    root,
    written,
    [],
    (source) => programs[split ? written.findIndex((entry) => entry.file === source.file) : 0],
  );
  return rows.map((messages) => messages.map((message) => message.messageId ?? ''));
}

describe('suggest-extract per program', () => {
  it('[PG-05] [regression] copies in one program are counted together and reported in the later file', () => {
    expect(lintAcross(false)).toStrictEqual([[], ['repeatedPolicy']]);
  });

  it('[PG-06] copies in different programs are not counted together', () => {
    expect(lintAcross(true)).toStrictEqual([[], []]);
  });
});

import { err, ok, settleSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import {
  listEntries,
  parseJson,
  pathKind,
  readText,
  valueOrThrow,
} from '../../../packages/tools/banned-words/src/airlocks/banned-words-io.ts';
import type { DirectoryEntry } from '../../../packages/tools/banned-words/src/airlocks/banned-words-io.ts';
import { AllowListError } from '../../../packages/tools/banned-words/src/errors.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';
import { useBannedWorkspaces } from './support/banned-words-workspace.ts';

const workspace = useBannedWorkspaces();

function defectCode(result: SyncResult<unknown, never>): unknown {
  return result.kind === 'defect' ? Reflect.get(Object(result.defect), 'code') : result.kind;
}

function byName(entries: readonly DirectoryEntry[]): readonly DirectoryEntry[] {
  return entries.toSorted((left, right) => left.name.localeCompare(right.name));
}

describe('banned-words airlocks', () => {
  it('[BWIO-01] pathKind tells a folder, a file and a missing path apart (valid)', () => {
    const root = workspace({ 'docs/a.md': 'x\n' });
    expect(valueOf(pathKind(`${root}/docs`))).toBe('folder');
    expect(valueOf(pathKind(`${root}/docs/a.md`))).toBe('file');
    expect(valueOf(pathKind(`${root}/docs/missing.md`))).toBe('missing');
  });

  it('[BWIO-02] listEntries gives the names with a folder flag (valid)', () => {
    const root = workspace({ 'docs/a.md': 'x\n', 'docs/inner/b.md': 'y\n' });
    expect(byName(valueOf(listEntries(`${root}/docs`)))).toStrictEqual([
      { name: 'a.md', folder: false },
      { name: 'inner', folder: true },
    ]);
  });

  it('[BWIO-03] listEntries of a file is a defect that holds ENOTDIR (exceptional)', () => {
    const root = workspace({ 'docs/a.md': 'x\n' });
    expect(defectCode(listEntries(`${root}/docs/a.md`))).toBe('ENOTDIR');
  });

  it('[BWIO-04] readText gives the text of a file (valid)', () => {
    const root = workspace({ 'docs/a.md': 'one adapter\n' });
    expect(valueOf(readText(`${root}/docs/a.md`))).toBe('one adapter\n');
  });

  it('[BWIO-05] readText of a folder is a defect that holds EISDIR (exceptional)', () => {
    const root = workspace({ 'docs/a.md': 'x\n' });
    expect(defectCode(readText(`${root}/docs`))).toBe('EISDIR');
  });

  it('[BWIO-06] parseJson gives the parsed value (valid)', () => {
    expect(valueOf(parseJson('[{"file":"a.md"}]', 'unused'))).toStrictEqual([{ file: 'a.md' }]);
  });

  it('[BWIO-07] parseJson of broken text is an AllowListError failure with the given message (invalid)', () => {
    const result = parseJson('{', 'x');
    expect(result.kind).toBe('failure');
    expect(messageOf(result)).toBe('x');
    expect(result.kind === 'failure' && result.error instanceof AllowListError).toBe(true);
  });

  it('[BWIO-08] valueOrThrow gives the value of ok and throws the defect it got (exceptional)', () => {
    expect(valueOrThrow(ok(5))).toBe(5);
    const defect = new Error('disk failure');
    const outcome = settleSync(() => valueOrThrow({ kind: 'defect', defect }));
    expect(outcome.kind === 'defect' && outcome.defect === defect).toBe(true);
    const failure = new AllowListError({ message: 'bad list' });
    const failed = settleSync(() => valueOrThrow(err(failure)));
    expect(failed.kind === 'defect' && failed.defect === failure).toBe(true);
  });
});

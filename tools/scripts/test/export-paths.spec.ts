import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { main } from '../export-paths.ts';
import { findingsOf } from '../export-paths-model.ts';
import type { MappingFacts } from '../export-paths-model.ts';
import type { ExportRow, ModuleDoc } from '../render-export-parse.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

const rowOf = (name: string, disposition: string, instead = 'x', kind = 'const'): ExportRow => ({
  name,
  kinds: [kind],
  disposition,
  instead,
  note: '',
});

const docOf = (rows: readonly ExportRow[], id = 'effect/Cache'): ModuleDoc => ({
  id,
  bundle: 'C08-effect-core-01.md',
  declared: rows.length,
  listed: rows.length,
  purpose: '',
  moduleDisposition: '',
  rows,
  rest: '',
});

const mappingOf = (...facts: readonly MappingFacts[]): ReadonlyMap<string, MappingFacts> =>
  new Map(facts.map((fact) => [fact.key, fact]));

describe('[export-paths] every Effect export has one automatic migration path', () => {
  it('[EP-01] a written row with an automatic mapping row passes', () => {
    const found = findingsOf(
      [docOf([rowOf('get', 'package')])],
      mappingOf({ key: 'Cache.get', fix: 'auto' }),
    );
    expect(found).toEqual([]);
  });

  it('[EP-02] a suggestion row counts as automatic', () => {
    const found = findingsOf(
      [docOf([rowOf('get', 'core')])],
      mappingOf({ key: 'Cache.get', fix: 'suggest' }),
    );
    expect(found).toEqual([]);
  });

  it('[EP-03] a written row with no mapping row is a no-path finding that names the row', () => {
    const [found, ...rest] = findingsOf([docOf([rowOf('get', 'platform')])], mappingOf());
    expect(rest).toEqual([]);
    expect(found).toMatchObject({ kind: 'no-path', module: 'effect/Cache', name: 'Cache.get' });
    expect(found?.detail).toBe('no mapping row');
  });

  it('[EP-04] a written row whose mapping row is manual is a no-path finding', () => {
    const [found] = findingsOf(
      [docOf([rowOf('get', 'standard')])],
      mappingOf({ key: 'Cache.get', fix: 'manual' }),
    );
    expect(found?.kind).toBe('no-path');
    expect(found?.detail).toBe('fix manual');
  });

  it('[EP-05] a removed or out-of-scope row passes with any mapping row and fails without', () => {
    const docs = [docOf([rowOf('a', 'not-needed'), rowOf('b', 'out-of-scope')])];
    expect(
      findingsOf(
        docs,
        mappingOf({ key: 'Cache.a', fix: 'manual' }, { key: 'Cache.b', fix: 'manual' }),
      ),
    ).toEqual([]);
    expect(findingsOf(docs, mappingOf()).map((found) => found.name)).toEqual([
      'Cache.a',
      'Cache.b',
    ]);
  });

  it('[EP-06] an open or tooling row is an undecided finding even when a mapping row exists', () => {
    const found = findingsOf(
      [docOf([rowOf('a', 'open'), rowOf('b', 'tooling')])],
      mappingOf({ key: 'Cache.a', fix: 'auto' }, { key: 'Cache.b', fix: 'auto' }),
    );
    expect(found.map((item) => item.kind)).toEqual(['undecided', 'undecided']);
  });

  it('[EP-07] one export name and kind with two different targets is ambiguous', () => {
    const found = findingsOf(
      [docOf([rowOf('get', 'package', 'one'), rowOf('get', 'core', 'two')])],
      mappingOf({ key: 'Cache.get', fix: 'auto' }),
    );
    expect(found.map((item) => item.kind)).toEqual(['ambiguous', 'ambiguous']);
  });

  it('[EP-08] the same name with two kinds is two exports, not an ambiguity', () => {
    const found = findingsOf(
      [docOf([rowOf('Entry', 'package', 'one', 'type'), rowOf('Entry', 'core', 'two', 'const')])],
      mappingOf({ key: 'Cache.Entry', fix: 'auto' }),
    );
    expect(found).toEqual([]);
  });

  it('[EP-13] a mapping row of effect does not resolve the same module name of another package', () => {
    const rows = [rowOf('get', 'package')];
    const found = findingsOf(
      [docOf(rows), docOf(rows, 'platform/node/Cache')],
      mappingOf({ key: 'Cache.get', fix: 'auto' }),
    );
    expect(found.map((item) => [item.module, item.detail])).toEqual([
      ['platform/node/Cache', 'the mapping row is for effect/Cache'],
    ]);
  });

  it('[EP-14] a mapping row of NodeRuntime resolves the two node packages only', () => {
    const rows = [rowOf('runMain', 'new-in-be')];
    const found = findingsOf(
      ['platform/node', 'platform/node-shared', 'platform/bun'].map((id) =>
        docOf(rows, `${id}/NodeRuntime`),
      ),
      mappingOf({ key: 'NodeRuntime.runMain', fix: 'auto' }),
    );
    expect(found.map((item) => item.module)).toEqual(['platform/bun/NodeRuntime']);
  });

  it('[EP-09] an empty module list has no finding', () => {
    expect(findingsOf([], mappingOf())).toEqual([]);
  });
});

describe('[export-paths] the report over the repository', () => {
  const capture = useConsoleCapture();

  it('[EP-10] the default run prints the summary and the undecided rows and exits 0', async () => {
    const code = await main([], REPO_ROOT);
    expect(code).toBe(0);
    const [first] = capture.logs;
    expect(first).toMatch(
      /^export-paths: \d+ of \d+ Effect export rows have no single automatic path/u,
    );
    expect(first).toContain('export-paths: undecided ');
  });

  it('[EP-11] --strict exits 1 while a finding is left', async () => {
    expect(await main(['--strict'], REPO_ROOT)).toBe(1);
  });

  it('[EP-12] a root without the conversion bundles is a tool error that exits 2', async () => {
    expect(await main(['--root', path.join(REPO_ROOT, 'docs')], REPO_ROOT)).toBe(2);
  });
});

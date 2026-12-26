import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { main } from '../src/export-paths.ts';
import { findingsOf } from '../src/export-paths-model.ts';
import type { MappingFacts } from '../src/export-paths-model.ts';
import type { ExportRow, ModuleDoc } from '../src/render-export-parse.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const BUNDLES = 'docs/conversion';
const MAPPING = 'lint/mapping.ts';
const USAGE =
  'usage: --bundles <folder> --mapping <file> [--root <folder>] [--strict] [--list <kind>]';
const SUMMARY =
  'export-paths: 2 of 3 Effect export rows have no single automatic path (undecided 1, ambiguous 0, no-path 1)';
const UNDECIDED = 'export-paths: undecided effect/Cache Cache.later (open): disposition open';
const NO_PATH = 'export-paths: no-path effect/Cache Cache.bare (platform): no mapping row';
const BUNDLE_TEXT = [
  '<!-- file: api/packages/effect/Cache.md -->',
  '# effect/Cache',
  'Upstream purpose: a fixture',
  'Module disposition: core',
  '',
  '## Exports (3)',
  '| Export | Kind | Disposition | better-effect equivalent | Note |',
  '|---|---|---|---|---|',
  '| `get` | const | `core` | `one` | |',
  '| `later` | const | `open` | undecided | |',
  '| `bare` | const | `platform` | `two` | |',
  '',
].join('\n');

type Form = readonly [name: string, args: readonly string[]];

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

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

function unusableForms(given: ReadonlyMap<string, string>): readonly Form[] {
  return [...given].flatMap(([name, value]): readonly Form[] => {
    const flag = `--${name}`;
    const others = [...given].flatMap(([other, kept]) =>
      other === name ? [] : [`--${other}`, kept],
    );
    const forms: readonly Form[] = [
      [`${flag} as the last argument`, [...others, flag]],
      [`${flag} with an empty value`, [flag, '', ...others]],
      [`${flag}= with an empty value`, [`${flag}=`, ...others]],
      [`${flag} before another option`, [flag, ...others]],
      [`${flag}= with an option as its value`, [`${flag}=--x`, ...others]],
    ];
    if (name === 'root') return forms;
    return [
      ...forms,
      [`${flag} absent`, others],
      [`${flag} after a bare --`, [...others, '--', flag, value]],
    ];
  });
}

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

describe('[export-paths] the report over a folder', () => {
  const capture = useConsoleCapture();
  let root = '';

  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'export-paths-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const write = (file: string, content: string): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };

  const run = async (args: readonly string[]): Promise<Run> => {
    capture.logs.splice(0);
    capture.errors.splice(0);
    const code = await main(args, root);
    return { code, out: capture.logs.join('\n'), err: capture.errors.join('\n') };
  };

  const resultsOf = async (forms: readonly Form[]): Promise<Readonly<Record<string, Run>>> => {
    const results: Record<string, Run> = {};
    for (const [name, args] of forms) results[name] = await run(args);
    return results;
  };

  it('[EP-12] a root without the conversion bundles is a tool error that exits 2', async () => {
    expect(await main(['--root', root, '--bundles', BUNDLES, '--mapping', MAPPING], '/')).toBe(2);
    expect(capture.errors).toStrictEqual(['docs/conversion not found']);
    expect(capture.logs).toStrictEqual([]);
  });

  it('[EP-15] the path report prints its usage for each unusable form of a location and reads each other form', async () => {
    write(`${BUNDLES}/C01-a.md`, BUNDLE_TEXT);
    write(MAPPING, "export const MAPPING = [{ key: 'Cache.get', fix: 'auto' }];\n");
    const unusable = unusableForms(
      new Map([
        ['root', root],
        ['bundles', BUNDLES],
        ['mapping', MAPPING],
      ]),
    );
    const usage: Run = { code: 2, out: '', err: USAGE };
    expect(await resultsOf(unusable)).toStrictEqual(
      Object.fromEntries(unusable.map(([name]) => [name, usage])),
    );

    const locations = ['--bundles', BUNDLES, '--mapping', MAPPING];
    const usable: readonly Form[] = [
      ['no --root', locations],
      [
        'each value after an equals sign',
        [`--root=${root}`, `--bundles=${BUNDLES}`, `--mapping=${MAPPING}`],
      ],
      [
        'each location given twice',
        [
          '--root',
          'nowhere',
          '--bundles',
          'nowhere',
          '--mapping',
          'nowhere.ts',
          '--root',
          root,
          ...locations,
        ],
      ],
      ['absolute paths', ['--bundles', `/${BUNDLES}`, '--mapping', `/${MAPPING}`]],
      ['an unknown option', ['--nope', ...locations]],
      ['an unknown kind', [...locations, '--list', 'nope']],
      ['--list with no kind', [...locations, '--list']],
    ];
    const report: Run = { code: 0, out: `${SUMMARY}\n${UNDECIDED}`, err: '' };
    expect(await resultsOf(usable)).toStrictEqual(
      Object.fromEntries(usable.map(([name]) => [name, report])),
    );

    expect(await run([...locations, '--strict', '--list', 'no-path'])).toStrictEqual({
      code: 1,
      out: `${SUMMARY}\n${NO_PATH}`,
      err: '',
    });
  });
});

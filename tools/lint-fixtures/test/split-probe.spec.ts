import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';

const FILES: readonly string[] = [
  'wire/test/error-reporter.spec.ts',
  'wire/test/error-reporter-options.spec.ts',
  'sync/test/support/channel.ts',
  'sync/test/channel.spec.ts',
  'sync/test/channel-options-read-once.spec.ts',
  'sync/test/channel-batch.spec.ts',
  'sync/test/channel-overflow.spec.ts',
  'sync/test/channel-abort.spec.ts',
  'sync/test/channel-close.spec.ts',
  'sync/test/channel-close-discard.spec.ts',
  'sync/test/support/task-map.ts',
  'sync/test/task-map.spec.ts',
  'sync/test/task-map-cleanup.spec.ts',
  'sync/test/task-map-behaviour.spec.ts',
  'sync/test/support/topic.ts',
  'sync/test/topic.spec.ts',
  'sync/test/topic-subscriptions.spec.ts',
  'sql-pg/test/support/classify-mssql.ts',
  'sql-pg/test/classify-mssql.spec.ts',
  'sql-pg/test/classify-mssql-inputs.spec.ts',
  'schema/test/support/json-schema-report.ts',
  'schema/test/support/json-schema-cases.ts',
  'schema/test/json-schema-conformance.spec.ts',
  'schedule/test/breaker-store.spec.ts',
  'schedule/test/breaker-store-state.spec.ts',
  'core/test/behaviour-scope-rows.spec.ts',
  'core/test/behaviour-scope-children-rows.spec.ts',
  'core/test/support/structured-concurrency.ts',
  'core/test/structured-concurrency.spec.ts',
  'core/test/structured-concurrency-failures.spec.ts',
  'core/test/structured-concurrency-stops.spec.ts',
  'config/test/support/config.ts',
  'config/test/config.spec.ts',
  'config/test/config-source.spec.ts',
  'config/test/config-source-answers.spec.ts',
];

function countedLines(file: string): number {
  const source = readFileSync(path.resolve(import.meta.dirname, '../../../packages', file), 'utf8');
  const messages = new Linter().verify(
    source,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        rules: { 'max-lines': ['error', { max: 0, skipBlankLines: true, skipComments: true }] },
      },
    ],
    { filename: 'probe.ts' },
  );
  const found = messages.map(({ message }) => /\((\d+)\)/u.exec(message)?.[1]);
  return Number(found[0]);
}

const RUNS =
  '/Users/valorkin/work/better-effect/effect/.worktrees/runs/valorkin/valorki-mac/valmac-worker-5@20270101T234332Z/inputs/test-runs';

const SUITES: readonly (readonly [string, string, readonly string[]])[] = [
  ['wire', 'r2-5-1-error-reporter', ['r2-3-1-error-reporter', 'r2-3-2-error-reporter-options']],
  [
    'channel-close',
    'r2-5-2-channel-close',
    ['r1-10-6-channel-close', 'r1-10-7-channel-close-discard'],
  ],
  [
    'channel',
    'r2-5-3-channel',
    [
      'r1-10-1-channel',
      'r1-10-2-channel-options-read-once',
      'r1-10-3-channel-batch',
      'r1-10-4-channel-overflow',
      'r1-10-5-channel-abort',
    ],
  ],
  [
    'task-map',
    'r2-5-4-task-map',
    ['r1-10-8-task-map', 'r1-10-9-task-map-cleanup', 'r1-10-10-task-map-behaviour'],
  ],
  ['topic', 'r2-5-5-topic', ['r2-4-6-topic', 'r2-4-7-topic-subscriptions']],
  ['json-schema', 'r2-5-7-json-schema-conformance', ['r2-3-7-json-schema-conformance']],
  ['breaker-store', 'r2-5-8-breaker-store', ['r2-3-3-breaker-store', 'r2-3-4-breaker-store-state']],
  [
    'scope-rows',
    'r2-5-9-behaviour-scope-rows',
    ['r2-3-8-behaviour-scope-rows', 'r2-3-9-behaviour-scope-children-rows'],
  ],
  [
    'config',
    'r2-6-1-config',
    ['r2-4-3-config', 'r2-4-4-config-source', 'r2-4-5-config-source-answers'],
  ],
];

function passedNames(run: string): string[] {
  const log = readFileSync(`${RUNS}/${run}.spec.ts.log`, 'utf8');
  const passed = log.split('### Passed')[1]?.split('\n### ')[0] ?? '';
  return passed
    .split('\n')
    .filter((line) => line.startsWith('- ') && line.includes(' :: '))
    .map((line) => line.slice(line.indexOf(' :: ') + 4));
}

const ROOT = path.resolve(import.meta.dirname, '../../..');

function listedNames(folder: string, spec: string): string[] {
  const out = path.join(tmpdir(), `split-probe-${String(process.pid)}.json`);
  execFileSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules/@rstest/core/bin/rstest.js'),
      'list',
      `test/${spec}`,
      `--json=${out}`,
    ],
    { cwd: path.join(ROOT, 'packages', folder), stdio: 'pipe' },
  );
  const listed = JSON.parse(readFileSync(out, 'utf8')) as readonly { readonly name: string }[];
  rmSync(out);
  return listed.map(({ name }) => name);
}

it.each([
  ['sql-pg', 'classify-mssql', ['classify-mssql', 'classify-mssql-inputs'], 100],
  [
    'core',
    'structured-concurrency',
    ['structured-concurrency', 'structured-concurrency-failures', 'structured-concurrency-stops'],
    95,
  ],
] as const)(
  'compares every listed name of %s/%s',
  { timeout: 60_000 },
  (folder, old, parts, count) => {
    const copy = path.join(ROOT, 'packages', folder, 'test', 'before-split.spec.ts');
    const source = execFileSync(
      'git',
      ['show', `origin/main:packages/${folder}/test/${old}.spec.ts`],
      {
        cwd: ROOT,
      },
    );
    let before: string[];
    writeFileSync(copy, source, { flag: 'wx' });
    try {
      before = listedNames(folder, 'before-split.spec.ts').toSorted();
    } finally {
      rmSync(copy);
    }
    const after = parts.flatMap((part) => listedNames(folder, `${part}.spec.ts`)).toSorted();
    console.log(JSON.stringify([old, before.length, after.length]));
    expect(before).toHaveLength(count);
    expect(after).toStrictEqual(before);
  },
);

it('compares the full case names before and after the split', () => {
  const rows = SUITES.map(([suite, before, after]) => {
    const old = passedNames(before).toSorted();
    const now = after.flatMap((run) => passedNames(run)).toSorted();
    const missing = old.filter((name) => !now.includes(name));
    const extra = now.filter((name) => !old.includes(name));
    const same = old.length > 0 && JSON.stringify(old) === JSON.stringify(now);
    return { suite, before: old.length, after: now.length, same, missing, extra };
  });
  console.log(JSON.stringify(rows.map((row) => [row.suite, row.before, row.after, row.same])));
  expect(rows.filter((row) => !row.same)).toStrictEqual([]);
});

it('measures the counted lines of the split files', () => {
  const rows = FILES.map((file) => [file, countedLines(file)] as const);
  console.log(JSON.stringify(rows));
  expect(rows.filter(([, lines]) => !(lines > 0 && lines <= 400))).toStrictEqual([]);
});

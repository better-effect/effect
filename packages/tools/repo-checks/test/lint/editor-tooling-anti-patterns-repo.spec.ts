import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CATALOGUE } from '@better-effect/lint/internal';
import { describe, expect, it } from '@rstest/core';

const ROOT = resolve(import.meta.dirname, '../../../../..');
const PAGE = 'docs/migration/editor-tooling-anti-patterns.md';

type Disposition = 'covered by' | 'platform/TS covers it' | 'not needed' | 'open';

interface ExpectedRow {
  readonly item: string;
  readonly disposition: Disposition;
  readonly rule: string;
}

interface PageRow {
  readonly item: string;
  readonly disposition: string;
  readonly reason: string;
  readonly followUp: string;
  readonly cells: number;
}

interface TypeProof {
  readonly item: string;
  readonly file: string;
  readonly marker: string;
}

const row = (item: string, disposition: Disposition, rule: string): ExpectedRow => ({
  item,
  disposition,
  rule,
});

const EXPECTED: readonly ExpectedRow[] = Object.freeze([
  row('catchUnfailableEffect', 'platform/TS covers it', ''),
  row('effectFnIife', 'not needed', ''),
  row('effectGenUses…', 'not needed', ''),
  row('effectInFailure', 'platform/TS covers it', ''),
  row('effectInVoidSuccess', 'covered by', 'no-floating-op'),
  row('effectTryWithoutCatch', 'platform/TS covers it', ''),
  row('globalErrorInEffectCatch', 'covered by', 'no-generic-error'),
  row('globalErrorInEffectFailure', 'covered by', 'no-generic-error'),
  row('layerMergeAllWithDependencies', 'not needed', ''),
  row('lazyEffect', 'not needed', ''),
  row('lazyPromiseInEffectSync', 'open', ''),
  row('leakingRequirements', 'covered by', 'no-unused-deps'),
  row('multipleEffectProvide', 'not needed', ''),
  row('preferUnsafeConstructor', 'not needed', ''),
  row('returnEffectInGen', 'covered by', 'no-floating-op'),
  row('runEffectInsideEffect', 'covered by', 'no-nested-run'),
  row('schemaSyncInEffect', 'covered by', 'no-throwing-parse'),
  row('scopeInLayerEffect', 'not needed', ''),
  row('strictEffectProvide', 'not needed', ''),
  row('tryCatchInEffectGen', 'covered by', 'no-catch-all-in-op'),
  row('unknownInEffectCatch', 'covered by', 'use-unknown-in-catch-callback-variable'),
]);

const FIXTURE_SPECS: readonly string[] = Object.freeze([
  'packages/lint/test/rules/editor-tooling-anti-patterns.spec.ts',
  'packages/lint/test/typed-error-rules.spec.ts',
]);

const TYPE_PROOFS: readonly TypeProof[] = Object.freeze([
  Object.freeze({
    item: 'catchUnfailableEffect',
    file: 'packages/core/test/typetest-editor-tooling.ts',
    marker: '@ts-expect-error -- catchUnfailableEffect:',
  }),
  Object.freeze({
    item: 'effectInFailure',
    file: 'packages/core/test/typetest-editor-tooling.ts',
    marker: '@ts-expect-error -- effectInFailure:',
  }),
  Object.freeze({
    item: 'effectTryWithoutCatch',
    file: 'packages/kernel/test/typetest-airlock-classify.ts',
    marker: '@ts-expect-error -- the classifier is required',
  }),
]);

function textOf(relative: string): string {
  const full = join(ROOT, relative);
  const present = existsSync(full);
  expect([relative, present]).toStrictEqual([relative, true]);
  if (!present) return '';
  return readFileSync(full, 'utf8');
}

function pageRowOf(line: string): readonly PageRow[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return [];
  const cells = trimmed
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  const item = (cells[0] ?? '').replaceAll('`', '');
  if (item === '' || item === 'Upstream item' || item.startsWith('---')) return [];
  return [
    {
      item,
      disposition: cells[1] ?? '',
      reason: cells[2] ?? '',
      followUp: cells[3] ?? '',
      cells: cells.length,
    },
  ];
}

function pageRows(): readonly PageRow[] {
  return textOf(PAGE).split('\n').flatMap(pageRowOf);
}

function problemOf(entry: PageRow): readonly string[] {
  const issue = /^#[1-9]\d*$/u;
  const problems: string[] = [];
  if (entry.cells !== 4) problems.push(`${entry.item}: not four cells`);
  if (entry.reason === '') problems.push(`${entry.item}: no reason`);
  if (entry.disposition === 'open' && !issue.test(entry.followUp)) {
    problems.push(`${entry.item}: open without an issue`);
  }
  if (entry.disposition !== 'open' && entry.followUp !== '') {
    problems.push(`${entry.item}: settled row names an issue`);
  }
  return problems;
}

function missingFixtures(titles: string): readonly string[] {
  return EXPECTED.flatMap((expected) => {
    if (expected.rule === '') return [];
    const title = `] ${expected.item}: ${expected.rule} reports `;
    return titles.includes(title) ? [] : [expected.item];
  });
}

function catalogueProblems(rows: readonly PageRow[]): readonly string[] {
  return EXPECTED.flatMap((expected) => {
    if (expected.rule === '') return [];
    const found = rows.find((entry) => entry.item === expected.item);
    const starts = found?.reason.startsWith(`\`${expected.rule}\``) === true;
    const built = CATALOGUE.some((entry) => entry.id === expected.rule && entry.status === 'built');
    return [
      ...(starts ? [] : [`${expected.item}: reason does not start with ${expected.rule}`]),
      ...(built ? [] : [`${expected.rule}: not built`]),
    ];
  });
}

const sample = (
  item: string,
  disposition: Disposition,
  reason: string,
  followUp: string,
  cells = 4,
): PageRow => ({ item, disposition, reason, followUp, cells });

describe('the mapping of the anti-pattern checks', () => {
  it('[ETA-09] the page maps each of the 21 upstream items once, in order, with its disposition', () => {
    expect(pageRows().map((entry) => [entry.item, entry.disposition])).toStrictEqual(
      EXPECTED.map((entry) => [entry.item, entry.disposition]),
    );
  });

  it('[ETA-10] each row has four cells and a reason, an open row names its issue and no other row names one', () => {
    expect(pageRows().flatMap(problemOf)).toStrictEqual([]);
  });

  it('[ETA-11] each covered row starts with its rule, and the catalogue holds the rule as built', () => {
    expect(catalogueProblems(pageRows())).toStrictEqual([]);
  });

  it('[ETA-12] [regression] each covered row has a fixture titled with its upstream item and its rule', () => {
    const titles = FIXTURE_SPECS.map((file) => textOf(file)).join('\n');
    expect(missingFixtures(titles)).toStrictEqual([]);
  });

  it('[ETA-13] [regression] each row that the compiler covers has an expected type error in a type fixture', () => {
    const missing = TYPE_PROOFS.flatMap((proof) =>
      textOf(proof.file).includes(proof.marker) ? [] : [proof.item],
    );
    expect(missing).toStrictEqual([]);
  });

  it('[ETA-14] [regression] a row with a missing cell, no reason, no issue while open, or an issue while settled is reported', () => {
    const settled = sample(
      'layerMergeAllWithDependencies',
      'not needed',
      'there are no layers',
      '',
    );
    const open = sample(
      'lazyPromiseInEffectSync',
      'open',
      'a callback can return a promise',
      '#5555',
    );
    expect(problemOf(settled)).toStrictEqual([]);
    expect(problemOf(open)).toStrictEqual([]);
    expect(problemOf({ ...settled, cells: 3 })).toStrictEqual([
      'layerMergeAllWithDependencies: not four cells',
    ]);
    expect(problemOf({ ...settled, reason: '' })).toStrictEqual([
      'layerMergeAllWithDependencies: no reason',
    ]);
    expect(problemOf({ ...open, followUp: '' })).toStrictEqual([
      'lazyPromiseInEffectSync: open without an issue',
    ]);
    expect(problemOf({ ...open, followUp: 'later' })).toStrictEqual([
      'lazyPromiseInEffectSync: open without an issue',
    ]);
    expect(problemOf({ ...settled, followUp: '#5555' })).toStrictEqual([
      'layerMergeAllWithDependencies: settled row names an issue',
    ]);
  });
});

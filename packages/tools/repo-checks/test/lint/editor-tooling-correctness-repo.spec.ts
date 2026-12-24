import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../../../../lint/src/catalogue.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const PAGE = 'docs/migration/editor-tooling-correctness.md';
const KERNEL_TYPE_TEST = 'packages/kernel/test/typetest-named-error.ts';

const UPSTREAM_ITEMS: readonly string[] = Object.freeze([
  'anyUnknownInErrorContext',
  'classSelfMismatch',
  'duplicatePackage',
  'effectFnImplicitAny',
  'errorPayloadShadowsName',
  'experimentalApiUsage',
  'floatingEffect',
  'floatingEffectInVitest',
  'genericEffectServices',
  'missingEffectContext',
  'missingEffectError',
  'missingLayerContext',
  'missingReturnYieldStar',
  'missingStarInYieldEffectGen',
  'nonObjectEffectServiceType',
  'obsoleteMatchImport',
  'obsoleteSchemaImport',
  'outdatedApi',
  'outdatedEffectCodegen',
  'overriddenSchemaConstructor',
  'promiseInEffectSuccess',
  'schemaClassMissingBrand',
  'schemaClassObjectLiteral',
  'schemaLiteralNonFinite',
  'schemaOpaqueInstanceMember',
  'unsafeEffectTypeAssertion',
  'unstableApiUsage',
  'unsupportedServiceAccessors',
  'apiStabilityLeak',
]);

const DISPOSITIONS: readonly string[] = Object.freeze([
  'covered by',
  'platform/TS covers it',
  'not needed',
  'open',
]);

const RULE_IN_CELL = /`(no-[a-z-]+)`/gu;
const ROW = /^\| `(\w+)`\s*\| ([^|]+?)\s*\| (.*?)\s*\| (#\d+)?\s*\|$/u;

interface Entry {
  readonly item: string;
  readonly disposition: string;
  readonly mechanism: string;
  readonly followUp: string;
}

const read = (relative: string): string => readFileSync(path.join(ROOT, relative), 'utf8');

const entriesOf = (markdown: string): readonly Entry[] =>
  markdown.split('\n').flatMap((line) => {
    const [, item = '', disposition = '', mechanism = '', followUp = ''] = ROW.exec(line) ?? [];
    return item === '' ? [] : [{ item, disposition, mechanism, followUp }];
  });

const problemsOf = (entries: readonly Entry[]): readonly string[] => [
  ...UPSTREAM_ITEMS.filter(
    (item) => entries.filter((entry) => entry.item === item).length !== 1,
  ).map((item) => `${item}: not exactly once`),
  ...entries
    .filter((entry) => !UPSTREAM_ITEMS.includes(entry.item))
    .map((entry) => `${entry.item}: not an upstream item`),
  ...entries
    .filter((entry) => !DISPOSITIONS.includes(entry.disposition))
    .map((entry) => `${entry.item}: disposition ${entry.disposition}`),
  ...entries
    .filter((entry) => entry.disposition === 'open' && entry.followUp === '')
    .map((entry) => `${entry.item}: open without an issue`),
];

const ruleIDsOf = (entry: Entry): readonly string[] =>
  Array.from(entry.mechanism.matchAll(RULE_IN_CELL), (found) => found[1] ?? '');

const SPECS_WITH_FIXTURES: readonly string[] = Object.freeze([
  'packages/lint/test/rules/editor-tooling-correctness.spec.ts',
  'packages/lint/test/rules/no-untyped-failure.spec.ts',
  'packages/lint/test/strict-type-assertion.spec.ts',
]);

describe('the mapping of the correctness checks of the Effect editor tooling', () => {
  it('[ETC-07] the page maps every upstream item exactly once and nothing else', () => {
    expect(problemsOf(entriesOf(read(PAGE)))).toEqual([]);
  });

  it('[ETC-08] [regression] a table with a missing, doubled, unknown or unsettled row is reported', () => {
    const entries: readonly Entry[] = UPSTREAM_ITEMS.map((item) => ({
      item,
      disposition: 'not needed',
      mechanism: '',
      followUp: '',
    }));
    const target = 'floatingEffect';
    const changed = (change: Partial<Entry>): readonly Entry[] =>
      entries.map((entry) => (entry.item === target ? { ...entry, ...change } : entry));
    const twice = [...entries, ...entries.filter((entry) => entry.item === target)];
    const extra = [
      ...entries,
      { item: 'somethingElse', disposition: 'not needed', mechanism: '', followUp: '' },
    ];
    expect(problemsOf(entries.filter((entry) => entry.item !== target))).toEqual([
      `${target}: not exactly once`,
    ]);
    expect(problemsOf(twice)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(extra)).toEqual(['somethingElse: not an upstream item']);
    expect(problemsOf(changed({ disposition: 'later' }))).toEqual([`${target}: disposition later`]);
    expect(problemsOf(changed({ disposition: 'open', followUp: '' }))).toEqual([
      `${target}: open without an issue`,
    ]);
  });

  it('[ETC-09] each rule that the page names exists in the catalogue', () => {
    const named = entriesOf(read(PAGE)).flatMap(ruleIDsOf);
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((id) => !CATALOGUE.some((row) => row.id === id))).toEqual([]);
  });

  it('[ETC-10] each covered row that names a rule has a fixture titled with its upstream item', () => {
    const titles = SPECS_WITH_FIXTURES.map(read).join('\n');
    const without = entriesOf(read(PAGE))
      .filter((entry) => entry.disposition === 'covered by' && ruleIDsOf(entry).length > 0)
      .filter((entry) => !titles.includes(`] ${entry.item}:`));
    expect(without.map((entry) => entry.item)).toEqual([]);
  });

  it('[ETC-11] [regression] the field named name stays rejected by the kernel type of NamedError', () => {
    expect(read(KERNEL_TYPE_TEST)).toContain(
      '@ts-expect-error -- a fields type cannot declare name',
    );
  });
});

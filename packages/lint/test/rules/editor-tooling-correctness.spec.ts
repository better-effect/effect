import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import { CATALOGUE } from '../../src/catalogue.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import { noFailWithoutReturnRule } from '../../src/rules/no-fail-without-return.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noNameClassMismatchRule } from '../../src/rules/no-name-class-mismatch.ts';
import { noRenamedApiRule } from '../../src/rules/no-renamed-api.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const CORE = "import { NamedError, op } from '@better-effect/core';";
const NOT_FOUND = "class NotFound extends NamedError('NotFound')<{ id: string }> {}";

const RUN_FLOATING = lines(
  "import { op, run } from '@better-effect/core';",
  'const job = op()(async () => 1);',
  "it('runs the job', async () => {",
  '  run(job, {});',
  '});',
);

runRuleCases(
  'no-name-class-mismatch',
  noNameClassMismatchRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-01] [regression] classSelfMismatch: a class whose declared name differs from its own name',
        code: lines(CORE, "class NotFound extends NamedError('Missing')<{ id: string }> {}"),
        errors: [
          reportWithSuggestions('tagMismatch', [
            { messageId: 'renameTag', output: lines(CORE, NOT_FOUND) },
          ]),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'] },
);

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-02] [regression] floatingEffect: an op run that nobody awaits',
        code: RUN_FLOATING,
        errors: [{ messageId: 'floatingCall' }],
        output: RUN_FLOATING.replace('  run(', '  await run('),
      },
      {
        name: '[ETC-03] [regression] floatingEffectInVitest: a test callback that runs an op nobody awaits',
        code: RUN_FLOATING,
        filename: 'job.spec.ts',
        errors: [{ messageId: 'floatingCall' }],
        output: RUN_FLOATING.replace('  run(', '  await run('),
      },
    ],
  },
  { hosts: ['eslint'] },
);

const NOT_RETURNED = lines(
  CORE,
  NOT_FOUND,
  'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
  '  fail(new NotFound({ id }));',
  '  return id;',
  '});',
);

runRuleCases(
  'no-fail-without-return',
  noFailWithoutReturnRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-04] [regression] missingReturnYieldStar: a failure that is built but not returned',
        code: NOT_RETURNED,
        errors: [{ messageId: 'failNotReturned' }],
        output: NOT_RETURNED.replace('  fail(', '  return fail('),
      },
    ],
  },
  { hosts: ['eslint'] },
);

const TAGGED = lines(
  "import { Tagged } from '@better-effect/core';",
  "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
);

runRuleCases(
  'no-renamed-api',
  noRenamedApiRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-05] [regression] outdatedApi: an import of a renamed core export',
        code: TAGGED,
        errors: [{ messageId: 'renamedApi' }, { messageId: 'renamedApi' }],
        output: TAGGED.replaceAll('Tagged', 'NamedError'),
      },
    ],
  },
  { hosts: ['eslint'] },
);

const THROWN = lines(
  CORE,
  NOT_FOUND,
  "export const find = op('find')(async () => {",
  "  throw new NotFound({ id: 'a' });",
  '});',
);

runRuleCases(
  'no-throw-in-op',
  noThrowInOpRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-06] [regression] missingEffectError: a thrown error class that the op spec does not declare',
        code: THROWN,
        errors: [
          reportWithSuggestions('throwInOp', [
            {
              messageId: 'returnFailAndDeclare',
              output: THROWN.replace("op('find')", "op<{ errors: NotFound }>('find')")
                .replace('async () =>', 'async ({ fail }) =>')
                .replace('throw new', 'return fail(new')
                .replace("'a' });", "'a' }));"),
            },
          ]),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'] },
);

const ROOT = path.resolve(import.meta.dirname, '../../../..');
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

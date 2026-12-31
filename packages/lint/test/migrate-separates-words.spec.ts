import assert from 'node:assert/strict';
import { expect, it } from '@rstest/core';
import type { Linter } from 'eslint';
import type { YagniRule } from '../src/kit/create-rule.ts';
import { rules } from '../src/rules/index.ts';
import { runRuleCases } from './harness.ts';
import type { InvalidCase } from './harness.ts';
import { reportAt } from './support/cases.ts';
import type { ExpectedReport } from './support/cases.ts';
import { lintWith } from './support/parse.ts';
import { SITE_CASES } from './support/site-cases.ts';
import type { SiteCase } from './support/site-cases.ts';

interface Rewrite extends InvalidCase {
  readonly rule: string;
}

const lines = (...rows: readonly string[]): string => rows.join('\n');

function ruleNamed(name: string): YagniRule {
  const rule = rules[name];
  assert(rule !== undefined, `rule ${name} is not registered`);
  return rule;
}

const EFFECT = "import { Effect } from 'effect';";
const CAUSE = "import { Cause, Effect } from 'effect';";

const settled = (last: string): string =>
  lines(
    CAUSE,
    "const a = op('a')(async ({ use }) => {",
    '  const o = await use(settle(write));',
    "  if (o.kind === 'ok') return o.value;",
    `  const e = causeOf(o); ${last}`,
    '});',
  );

const REWRITES: readonly Rewrite[] = [
  {
    name: '[WJ-20] migrate-combinators keeps return apart from the op it writes',
    rule: 'migrate-combinators',
    code: lines(EFFECT, 'function one() { return((Effect)).succeed(1); }'),
    errors: [reportAt('autoOp', 2, 24)],
    output: lines(EFFECT, "function one() { return op('sample_L2')(async () => 1); }"),
    filename: 'src/sample.ts',
  },
  {
    name: '[WJ-21] migrate-pipe keeps return apart from the call it writes',
    rule: 'migrate-pipe',
    code: lines(EFFECT, 'function one() { return((load)).pipe(Effect.map(f)); }'),
    errors: [reportAt('autoPipe', 2, 24)],
    output: lines(EFFECT, 'function one() { return Effect.map(load, f); }'),
  },
  {
    name: '[WJ-22] migrate-error-handling keeps return apart from a replaced value',
    rule: 'migrate-error-handling',
    code: lines(
      CAUSE,
      'const a = Effect.catchCause(write, (cause) => { const e = Cause.squash(cause); return(Effect).succeed(1); });',
    ),
    errors: [reportAt('autoSettleBody', 2, 11)],
    output: settled('return 1;'),
  },
  {
    name: '[WJ-23] migrate-error-handling keeps return apart from an inserted call',
    rule: 'migrate-error-handling',
    code: lines(
      CAUSE,
      'const a = Effect.catchCause(write, (cause) => { const e = Cause.squash(cause); return(rescue)(e); });',
    ),
    errors: [reportAt('autoSettleBody', 2, 11)],
    output: settled('return await use((rescue)(e));'),
  },
  {
    name: '[WJ-24] migrate-promise-interop keeps return apart from resolve',
    rule: 'migrate-promise-interop',
    code: lines(
      EFFECT,
      'const a = Effect.callback<number>((resume) => { job((n) => { return(resume)(Effect.succeed(n)); }); });',
    ),
    errors: [reportAt('autoCallback', 2, 11)],
    output: lines(
      EFFECT,
      'const a = airlock({ classify: (cause) => { throw cause; }, retryOnError: false })(() => new Promise<number>((resolve) => { job((n) => { return resolve(n); }); }));',
    ),
  },
  {
    name: '[WJ-25] migrate-time keeps await apart from the clock',
    rule: 'migrate-time',
    code: lines(
      "import { TestClock } from 'effect';",
      'const clock = fakeClock({ now: 1 });',
      'const t = op()(async ({ use }) => { await(use)(TestClock.adjust(1000)); });',
    ),
    errors: [reportAt('autoClockMover', 3, 48)],
    output: lines(
      "import { TestClock } from 'effect';",
      'const clock = fakeClock({ now: 1 });',
      'const t = op()(async () => { await clock.advance(1000); });',
    ),
  },
  {
    name: '[WJ-26] migrate-resources keeps the end of its rewrite apart from the next word',
    rule: 'migrate-resources',
    code: lines(EFFECT, 'const a = Effect.scoped(job)in table;'),
    errors: [reportAt('autoScoped', 2, 11)],
    output: lines(EFFECT, 'const a = job in table;'),
  },
  {
    name: '[WJ-27] migrate-run keeps await apart from the run call below its wiring line',
    rule: 'migrate-run',
    code: lines(
      "import { run } from '@better-effect/core';",
      'const flaky = { store: () => impl };',
      'const r = await(run)(p, flaky);',
    ),
    errors: [reportAt('autoRunFactoryDeps', 3, 16)],
    output: lines(
      "import { run } from '@better-effect/core';",
      'const flaky = { store: () => impl };',
      "const flakyWiring = wire(flaky, { onBuildFailure: 'keep' });",
      "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring)))), {});",
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[WJ-28] migrate-gen keeps else apart from a failing yield',
    rule: 'migrate-gen',
    code: lines(
      EFFECT,
      'const a = Effect.gen(function* () { const v = yield* load; if (v) return v; else(yield* Effect.fail(new Gone())); return v; });',
    ),
    errors: [reportAt('autoGen', 2, 11)],
    output: lines(
      EFFECT,
      "const a = op<{ errors: Gone | ErrorOf<typeof load>; deps: Deps<typeof load> }>('a')(async ({ use, fail }) => { const v = await use(load); if (v) return v; else return fail(new Gone()); return v; });",
    ),
  },
  {
    name: '[WJ-29] migrate-concurrency keeps else apart from the abort of a fiber',
    rule: 'migrate-concurrency',
    code: lines(
      "import { Effect, Fiber } from 'effect';",
      'const a = op()(async ({ use }) => {',
      '  const f = await use(Effect.fork(poll));',
      '  if (ready) await use(step); else(await use(Fiber.interrupt(f)));',
      '});',
    ),
    errors: [reportAt('autoScope', 3, 23)],
    output: lines(
      "import { Effect, Fiber } from 'effect';",
      'const a = op()(async ({ use }) => {',
      '  await use(scope(async (s) => {',
      '    const f = s.spawn(poll);',
      '    if (ready) await use(step); else {',
      '      f.abort();',
      '      await f.done;',
      '    }',
      "  }, { onExit: 'abort' }));",
      '});',
    ),
  },
  {
    name: '[WJ-31] [regression] migrate-combinators adds no space after a bracket, an equals sign or a space',
    rule: 'migrate-combinators',
    code: lines(
      EFFECT,
      'run((Effect).succeed(2));',
      'const a = [(Effect).succeed(3)];',
      'const b =(Effect).succeed(4);',
      'const c = (Effect).succeed(5);',
    ),
    errors: [
      reportAt('autoOp', 2, 5),
      reportAt('autoOp', 3, 12),
      reportAt('autoOp', 4, 10),
      reportAt('autoOp', 5, 11),
    ],
    output: lines(
      EFFECT,
      "run(op('sample_L2')(async () => 2));",
      "const a = [op('sample_L3')(async () => 3)];",
      "const b =op('b')(async () => 4);",
      "const c = op('c')(async () => 5);",
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[WJ-33] [regression] migrate-services keeps await apart from a later edit of its spanned rewrite',
    rule: 'migrate-services',
    code: lines(
      "import { ManagedRuntime } from 'effect';",
      'const rt = ManagedRuntime.make(layer);',
      'export async function shutdown() { await(rt).dispose(); }',
    ),
    errors: [reportAt('autoManagedRuntime', 2, 12)],
    output: lines(
      "import { ManagedRuntime } from 'effect';",
      "const rt = wire(layer, { onBuildFailure: 'keep' });",
      'export async function shutdown() { await rt[Symbol.asyncDispose](); }',
    ),
  },
];

for (const { rule, ...entry } of REWRITES) {
  runRuleCases(
    rule,
    ruleNamed(rule),
    { valid: [], invalid: [entry] },
    { hosts: ['eslint', 'oxlint'] },
  );
}

const suggesting = (output: string): ExpectedReport => ({
  ...reportAt('suggestRetryOnValue', 8, 31),
  suggestions: [{ messageId: 'retryOnValue', output }],
});

const RETRY_HEAD: readonly string[] = [
  "import { op } from '@better-effect/core';",
  "import { recover, retry } from '@better-effect/kit';",
];

runRuleCases(
  'migrate-schedule',
  ruleNamed('migrate-schedule'),
  {
    valid: [],
    invalid: [
      {
        name: '[WJ-30] migrate-schedule keeps return apart from the suggested retry',
        code: lines(
          ...RETRY_HEAD,
          'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
          '  const last = await send();',
          '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
          '  return last;',
          '});',
          'export function out() { return(recover)(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome }); }',
        ),
        options: [{ modernize: true }],
        errors: [
          suggesting(
            lines(
              ...RETRY_HEAD,
              "const attempt = op('attempt')(async () => {",
              '  const last = await send();',
              '  return last;',
              '});',
              'export function out() { return retry(attempt, { times: 1, delay: 250, retryIf: (last) => isRetryable(last) }); }',
            ),
          ),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'] },
);

const GLUED_BEFORE: Readonly<Record<string, readonly string[]>> = {
  'migrate-rational': ['autoFraction'],
  'migrate-cache': ['autoCacheGet', 'autoCacheMember', 'autoMemo', 'autoMemoHoist'],
  'migrate-combinators': ['autoBody', 'autoCombinator', 'autoFlip', 'autoOp'],
  'migrate-concurrency': ['autoAll', 'autoAny', 'autoTimeout'],
  'migrate-error-handling': [
    'autoAsResult',
    'autoCatchIf',
    'autoMapError',
    'autoOrElse',
    'autoRecoverFail',
    'autoSettleBody',
    'autoSettleExit',
  ],
  'migrate-gen': ['autoGen'],
  'migrate-logging': ['autoLog', 'autoLogChild'],
  'migrate-pipe': ['autoPipe'],
  'migrate-promise-interop': ['autoAirlock', 'autoCallback'],
  'migrate-resources': ['autoEnsuring', 'autoResource', 'autoScoped'],
  'migrate-run': ['autoRunExit', 'autoRunFactoryDeps', 'autoRunProvide', 'autoRunSyncUnwrap'],
  'migrate-schedule': ['autoRepeat', 'autoRetry', 'autoRetryIdempotent'],
  'migrate-schema': [
    'autoAnnotate',
    'autoDecode',
    'autoFilter',
    'autoFilterCheck',
    'autoFilterCheckThrows',
    'autoFilterThrows',
    'autoIssueFormat',
    'autoIssueRead',
    'autoMissingKey',
    'autoOptionalKey',
    'autoString',
    'autoStruct',
  ],
  'migrate-services': ['autoManagedRuntime', 'autoStaticLayerUse'],
  'migrate-tagged-error': ['autoDataError', 'autoTaggedError'],
  'migrate-time': ['autoFakeClock', 'autoNow', 'autoParseDuration'],
};

const KEYWORDS: readonly string[] = ['return', 'await', 'typeof', 'extends'];
const NOT_A_SITE: readonly string[] = [
  'import',
  'export',
  'class',
  'const',
  'async',
  'new',
  'yield',
  'await',
  'type',
];

interface Variant {
  readonly keyword: string;
  readonly code: string;
}

function variantAt(code: string, { line, column }: Linter.LintMessage): Variant | undefined {
  const rowsBefore = code.split('\n').slice(0, line - 1);
  const at = rowsBefore.reduce((sum, row) => sum + row.length + 1, column - 1);
  const name = /^[A-Za-z_$][\w$]*/u.exec(code.slice(at))?.[0];
  if (name === undefined || NOT_A_SITE.includes(name)) return undefined;
  const head = code.slice(0, at);
  const word = /[a-z]+$/u.exec(head.trimEnd())?.[0] ?? '';
  const held = KEYWORDS.includes(word);
  const front = held ? head.trimEnd() : `${head}typeof`;
  return {
    keyword: held ? word : 'typeof',
    code: `${front}(${name})${code.slice(at + name.length)}`,
  };
}

function fixedOnce(code: string, messages: readonly Linter.LintMessage[]): string {
  const fixes = messages.flatMap(({ fix }) => fix ?? []);
  let fixed = code;
  let limit = code.length;
  for (const { range, text } of fixes.toSorted((left, right) => right.range[0] - left.range[0])) {
    if (range[1] > limit) continue;
    fixed = `${fixed.slice(0, range[0])}${text}${fixed.slice(range[1])}`;
    limit = range[0];
  }
  return fixed;
}

const gluedCount = (keyword: string, code: string): number =>
  code
    .split(keyword)
    .slice(1)
    .filter((rest) => /^[\w$]/u.test(rest)).length;

function outcomeOf({ rule, options = [], filename = 'src/sample.ts' }: SiteCase, variant: Variant) {
  const lint = (code: string) => lintWith(ruleNamed(rule), code, [...options], filename);
  const messages = lint(variant.code);
  const fixed = fixedOnce(variant.code, messages);
  if (messages.some(({ fatal }) => fatal === true) || fixed === variant.code) return undefined;
  const { keyword } = variant;
  return gluedCount(keyword, fixed) > gluedCount(keyword, variant.code) ? 'glued' : 'apart';
}

function sweep() {
  const outcomes = new Map<string, 'glued' | 'apart'>();
  for (const site of SITE_CASES) {
    const { rule, code, options = [], filename = 'src/sample.ts' } = site;
    for (const message of lintWith(ruleNamed(rule), code, [...options], filename)) {
      const variant = message.fix === undefined ? undefined : variantAt(code, message);
      const outcome = variant === undefined ? undefined : outcomeOf(site, variant);
      const key = `${rule}/${String(message.messageId)}`;
      if (outcome !== undefined && outcomes.get(key) !== 'glued') outcomes.set(key, outcome);
    }
  }
  return outcomes;
}

it('[WJ-32] no site case glues a keyword when its first name stands in parentheses after one', () => {
  const outcomes = sweep();
  const expected = Object.entries(GLUED_BEFORE).flatMap(([rule, ids]) =>
    ids.map((id) => `${rule}/${id}`),
  );
  expect(expected.filter((key) => !outcomes.has(key))).toStrictEqual([]);
  expect([...outcomes].filter(([, outcome]) => outcome === 'glued')).toStrictEqual([]);
}, 60_000);

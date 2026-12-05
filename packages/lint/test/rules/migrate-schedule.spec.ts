import { describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';
import { noSuspiciousDurationRule } from '../../src/rules/no-suspicious-duration.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
const HEADER = "import { Duration, Effect, Schedule } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

// T-1177: the better-effect names the operand of a retry can be built from (the deadline and the combinators
// that keep the error type, or change it).
const CORE_HEADER = `${HEADER}import { map, mapError, recover, timeout } from '@better-effect/core';\n`;
const withCore = (code: string): string => `${CORE_HEADER}${code}`;

const valid: ValidCase[] = [
  {
    name: '[migrate-schedule] the fake-error retry-on-value pattern is not reported by default',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] already migrated',
    code: withHeader(
      lines(
        "import { retry } from '@better-effect/schedule';",
        'retry(x, { times: 3, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a deadline without a retry is not reported',
    code: "import { timeout } from '@better-effect/core';\nexport const timed = timeout(x, 500);",
  },
  {
    name: '[migrate-schedule] [SP-17] the marked output is already migrated',
    code: lines(
      "import { idempotent, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] a retry method of another library',
    code: withHeader('client.retry(x, { times: 3 });'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schedule] a while predicate next to a bound and a spaced schedule becomes retryOnError',
    code: withHeader(
      "Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis'), while: (e) => e._tag === 'Unavailable' });",
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      "retry(x, { times: 2, delay: 10 /* ms */, retryOnError: (e) => e._tag === 'Unavailable' });",
    ),
  },
  {
    name: '[migrate-schedule] a while predicate next to times only',
    code: withHeader('Effect.retry(x, { times: 3, while: (e) => e.transient });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 3, retryOnError: (e) => e.transient });'),
  },
  {
    name: '[migrate-schedule] times combined with spaced',
    code: withHeader(
      'Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(Duration.millis(250)) });',
    ),
    errors: [reportAt('autoRetry', 2, 1)],
    output: withHeader('retry(attempt, { times: 1, delay: 250, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] spaced with a named constant keeps the constant',
    code: withHeader(
      'Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(RETRY_DELAY) });',
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(attempt, { times: 1, delay: RETRY_DELAY, retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] a schedule only, recurs',
    code: withHeader('Effect.retry(x, Schedule.recurs(3));'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 3, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] exponential with an explicit factor',
    code: withHeader(
      "Effect.retry(x, { times: 5, schedule: Schedule.exponential('100 millis', 2) });",
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { times: 5, policy: exponential({ base: 100, factor: 2 }), retryOnError: () => true });',
    ),
  },
  {
    name: "[migrate-schedule] exponential without a factor writes Effect's default factor 2",
    code: withHeader(
      'Effect.retry(x, { times: 2, schedule: Schedule.exponential(Duration.millis(50)) });',
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { times: 2, policy: exponential({ base: 50, factor: 2 }), retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] times alone retries at once and no delay is written',
    code: withHeader('Effect.retry(x, { times: 3 });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 3, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] times 0 is kept',
    code: withHeader('Effect.retry(x, { times: 0, schedule: Schedule.spaced(10) });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 0, delay: 10, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] an unbounded spaced schedule becomes a policy (times Infinity is rejected by retry)',
    code: withHeader(lines('Effect.retry(x, Schedule.spaced(10));', 'Effect.retry(y, {});')),
    errors: [report('autoRetry'), report('autoRetry')],
    output: withHeader(
      lines(
        'retry(x, { policy: () => 10, retryOnError: () => true });',
        'retry(y, { policy: () => 0, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] repeat with recurs and spaced',
    code: withHeader('Effect.repeat(x, { times: 2, schedule: Schedule.spaced(1000) });'),
    errors: [report('autoRepeat')],
    output: withHeader('repeat(x, { times: 2, delay: 1000 });'),
  },
  {
    name: '[migrate-schedule] repeat with recurs only',
    code: withHeader('Effect.repeat(x, Schedule.recurs(4));'),
    errors: [report('autoRepeat')],
    output: withHeader('repeat(x, { times: 4 });'),
  },
  {
    name: '[T-1051] a small duration in millis is written with the unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 10 /* ms */, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] a small Duration.millis is written with the unit comment',
    code: withHeader(
      'Effect.repeat(x, { times: 3, schedule: Schedule.spaced(Duration.millis(5)) });',
    ),
    errors: [report('autoRepeat')],
    output: withHeader('repeat(x, { times: 3, delay: 5 /* ms */ });'),
  },
  {
    name: '[T-1051] a small exponential base in millis is written with the unit comment',
    code: withHeader("Effect.retry(x, { times: 4, schedule: Schedule.exponential('20 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { times: 4, policy: exponential({ base: 20 /* ms */, factor: 2 }), retryOnError: () => true });',
    ),
  },
  {
    name: '[T-1051] an unbounded small spaced schedule in millis keeps the unit comment in the policy',
    code: withHeader("Effect.retry(x, Schedule.spaced('49 millis'));"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { policy: () => 49 /* ms */, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] a duration in seconds gets no unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('2 seconds') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 2_000, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] a millis value at the threshold gets no unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('50 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 50, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] zero millis gets no unit comment',
    code: withHeader("Effect.retry(x, { times: 2, schedule: Schedule.spaced('0 millis') });"),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: 0, retryOnError: () => true });'),
  },
  {
    name: '[T-1051] Duration.millis of a name gets no unit comment',
    code: withHeader(
      'Effect.retry(x, { times: 2, schedule: Schedule.spaced(Duration.millis(pause)) });',
    ),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: 2, delay: pause, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] [SP-17] a retry over a deadline marks the op',
    code: withCore('Effect.retry(timeout(x, 500), { times: 3 });'),
    errors: [reportAt('autoRetryIdempotent', 3, 1)],
    output: withCore('retry(idempotent(timeout(x, 500)), { times: 3, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] [SP-17] the mark goes around the whole operand when the deadline is wrapped by a pass-through combinator',
    code: withCore('Effect.retry(map(timeout(x, 500), f), { times: 2 });'),
    errors: [report('autoRetryIdempotent')],
    output: withCore(
      'retry(idempotent(map(timeout(x, 500), f)), { times: 2, retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a deadline imported under another name is still a deadline',
    code: `${HEADER}import { timeout as within } from '@better-effect/core';\nEffect.retry(within(x, 500), Schedule.recurs(2));`,
    errors: [report('autoRetryIdempotent')],
    output: `${HEADER}import { timeout as within } from '@better-effect/core';\nretry(idempotent(within(x, 500)), { times: 2, retryOnError: () => true });`,
  },
  {
    name: '[migrate-schedule] [SP-17] only the retry that could time out is marked',
    code: withCore(
      lines('Effect.retry(timeout(a, 500), { times: 1 });', 'Effect.retry(b, { times: 1 });'),
    ),
    errors: [report('autoRetryIdempotent'), report('autoRetry')],
    output: withCore(
      lines(
        'retry(idempotent(timeout(a, 500)), { times: 1, retryOnError: () => true });',
        'retry(b, { times: 1, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] an operand that is already marked is not wrapped twice',
    code: `${CORE_HEADER}import { idempotent } from '@better-effect/core';\nEffect.retry(idempotent(timeout(x, 500)), { times: 2 });`,
    errors: [report('autoRetry')],
    output: `${CORE_HEADER}import { idempotent } from '@better-effect/core';\nretry(idempotent(timeout(x, 500)), { times: 2, retryOnError: () => true });`,
  },
  {
    name: '[migrate-schedule] [SP-17] no deadline, no mark',
    code: withCore(
      lines('Effect.retry(fetchRow, { times: 3 });', 'Effect.retry(map(x, f), { times: 3 });'),
    ),
    errors: [report('autoRetry'), report('autoRetry')],
    output: withCore(
      lines(
        'retry(fetchRow, { times: 3, retryOnError: () => true });',
        'retry(map(x, f), { times: 3, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a deadline with a fallback, or one that is recovered or re-mapped, gets no mark',
    code: withCore(
      lines(
        'Effect.retry(timeout(x, 500, { orElse: g }), { times: 1 });',
        'Effect.retry(recover(timeout(x, 500), h), { times: 1 });',
        'Effect.retry(mapError(timeout(x, 500), f), { times: 1 });',
      ),
    ),
    errors: [report('autoRetry'), report('autoRetry'), report('autoRetry')],
    output: withCore(
      lines(
        'retry(timeout(x, 500, { orElse: g }), { times: 1, retryOnError: () => true });',
        'retry(recover(timeout(x, 500), h), { times: 1, retryOnError: () => true });',
        'retry(mapError(timeout(x, 500), f), { times: 1, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] repeat over a deadline gets no mark',
    code: withCore('Effect.repeat(timeout(x, 500), { times: 2 });'),
    errors: [report('autoRepeat')],
    output: withCore('repeat(timeout(x, 500), { times: 2 });'),
  },
  {
    name: '[migrate-schedule] [SP-17] a function named timeout that is not the core deadline is not one',
    code: withHeader(
      lines(
        'function timeout(op: unknown, ms: number): unknown {',
        '  return [op, ms];',
        '}',
        'Effect.retry(timeout(x, 500), { times: 2 });',
      ),
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      lines(
        'function timeout(op: unknown, ms: number): unknown {',
        '  return [op, ms];',
        '}',
        'retry(timeout(x, 500), { times: 2, retryOnError: () => true });',
      ),
    ),
  },
  {
    name: '[migrate-schedule] [SP-17] a schedule that cannot be rewritten leaves a retry over a deadline alone',
    code: withCore(
      'Effect.retry(timeout(x, 500), Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));',
    ),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] [SP-17] the old deadline is rewritten first and the mark is decided in the next pass',
    code: withHeader("Effect.retry(Effect.timeout(x, '1 second'), { times: 2 });"),
    errors: [report('autoRetry')],
    output: null,
  },
  {
    name: '[migrate-schedule] while and until predicates and composed schedules',
    code: withHeader(
      lines(
        "Effect.retry(x, { while: (e) => e._tag === 'T' });",
        'Effect.retry(y, Schedule.intersect(Schedule.recurs(3), Schedule.spaced(10)));',
      ),
    ),
    errors: [report('fallbackSchedule'), report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] Schedule.fixed',
    code: withHeader("const every = Schedule.fixed('1 second');"),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a duration that cannot be converted',
    code: withHeader('Effect.retry(x, { times: 2, schedule: Schedule.spaced(`${n} seconds`) });'),
    errors: [report('fallbackDuration')],
    output: null,
  },
  {
    name: '[migrate-schedule] the fake-error retry-on-value pattern with modernize enabled',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [
      reportWithSuggestions('suggestRetryOnValue', [
        {
          messageId: 'retryOnValue',
          output: withHeader(
            lines(
              "const attempt = op('attempt')(async () => {",
              '  const last = await send();',
              '  return last;',
              '});',
              'export const out = retry(attempt, { times: 1, delay: 250, retryIf: (last) => isRetryable(last) });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-schedule] modernize names the rewritten op with the Op suffix when its body already uses the const name',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const attempt = await send();',
        '  if (isRetryable(attempt)) return fail(new Retryable({ outcome: attempt }));',
        '  return attempt;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [
      reportWithSuggestions('suggestRetryOnValue', [
        {
          messageId: 'retryOnValue',
          output: withHeader(
            lines(
              "const attempt = op('attemptOp')(async () => {",
              '  const attempt = await send();',
              '  return attempt;',
              '});',
              'export const out = retry(attempt, { times: 1, delay: 250, retryIf: (attempt) => isRetryable(attempt) });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-schedule] modernize does not offer the change when the fake error is also raised elsewhere',
    code: withHeader(
      lines(
        "class Retryable extends NamedError('Retryable') {}",
        'const a = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));',
        'const b = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable()));',
        'export const out = recover(retry(a, { times: 1, delay: 5, retryOnError: () => true }), { Retryable: () => 0 });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

// Cross-rule scenarios (T-1051): migrate-schedule fixes the source, then no-suspicious-duration lints the
// output. ESLint 10 only: the harness compares hosts per rule; both rules are syntax-only text rewrites.
const CROSS_HEADER =
  "import { retry } from '@better-effect/schedule';\nimport { Effect, Schedule } from 'effect';\n";

function eslintRuleOf(name: string, rule: YagniRule): Rule.RuleModule {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-cross' },
    rules: { [name]: rule },
  });
  return plugin.rules[name] as unknown as Rule.RuleModule;
}

function configFor(name: string, rule: YagniRule): Linter.Config[] {
  return [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { h: { rules: { [name]: eslintRuleOf(name, rule) } } },
      rules: { [`h/${name}`]: 'error' },
    },
  ];
}

/** Output of migrate-schedule (fixed) and the message ids no-suspicious-duration reports on it. */
function migrateThenCheck(code: string): {
  readonly output: string;
  readonly findings: readonly string[];
} {
  const linter = new Linter();
  const fixed = linter.verifyAndFix(
    `${CROSS_HEADER}${code}`,
    configFor('migrate-schedule', migrateScheduleRule),
    'src/sample.ts',
  );
  const messages = linter.verify(
    fixed.output,
    configFor('no-suspicious-duration', noSuspiciousDurationRule),
    'src/sample.ts',
  );
  return {
    output: fixed.output.slice(CROSS_HEADER.length),
    findings: messages.map((message) => message.messageId ?? message.message),
  };
}

describe('migrate-schedule output under no-suspicious-duration', () => {
  it('[T-1051] the migrated output passes no-suspicious-duration', () => {
    const result = migrateThenCheck(
      "Effect.retry(x, { times: 2, schedule: Schedule.spaced('10 millis') });",
    );
    expect(result.output).toBe(
      'retry(x, { times: 2, delay: 10 /* ms */, retryOnError: () => true });',
    );
    expect(result.findings).toStrictEqual([]);
  });

  it('[T-1051] a bare small number has no unit, so no-suspicious-duration still reports the output', () => {
    const result = migrateThenCheck(
      'Effect.retry(x, { times: 2, schedule: Schedule.spaced(10) });',
    );
    expect(result.output).toBe('retry(x, { times: 2, delay: 10, retryOnError: () => true });');
    expect(result.findings).toStrictEqual(['suspiciousDuration']);
  });
});

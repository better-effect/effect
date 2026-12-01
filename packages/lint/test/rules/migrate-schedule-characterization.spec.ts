/*
# Feature: migrate-schedule characterization (packages/lint, src/rules/migrate-schedule.ts, src/rules/migrate-schedule/retry-on-value.ts)

Task T-1253 (REFACTOR, complexity <= 10 and max-depth 3). These scenarios pin what the rule does today for the
option shapes and the retry-on-value bail-outs that the main spec covers thinly, so the refactor cannot change them.
Expectations were recorded from the rule before the refactor; no behaviour is new.

```gherkin
Feature: migrate-schedule keeps its reports and rewrites through the refactor

  Background:
    Given a file that imports `Duration`, `Effect` and `Schedule` from 'effect'

  # valid
  Scenario: shapes that are not the retry-on-value pattern stay silent with modernize on
    Given `recover(...)` over a call that is not `retry(<identifier>, <options>)`, or with handlers that are not one arrow entry
    When the rule runs with `modernize: true`
    Then it reports nothing

  # valid
  Scenario: supported retry and repeat shapes are rewritten exactly as before
    Given `Effect.retry` / `Effect.repeat` with a member delay, a bounded exponential policy with a filter, an unbounded
      exponential policy, a delay-only repeat, or an unbound deadline operand
    When the rule runs with --fix
    Then it reports `autoRetry`, `autoRepeat` or `autoRetryIdempotent` and writes the same option text as before

  # invalid
  Scenario: unsupported schedule and option shapes are fallbacks
    Given a spread or extra argument in `Schedule.recurs` / `Schedule.spaced` / `Schedule.exponential`, an unmapped
      `Schedule` member, a schedule held in a variable, a computed, string, spread or unknown option key, two options
      for one slot, a filter on `repeat` or without a count, a missing or extra `retry` argument, or `Schedule.fixed`
    When the rule runs with --fix
    Then it reports `fallbackSchedule` (or `fallbackDuration` for a delay that cannot be converted) and changes nothing

  # exceptional
  Scenario: an inner Effect call defers the fix
    Given `Effect.retry(Effect.sleep(10), { times: 1 })`
    When the rule runs with --fix
    Then it reports `autoRetry` without a fix, so the inner call is migrated first

  # invalid
  Scenario: every unsafe retry-on-value variant is reported without a suggestion
    Given the fake-error pattern with modernize on, where the class is exported, the options or operand are not
      literal, the op has another factory, an expression body, more context members or no context parameter, the guard
      is missing, has an else or a block, fails with a non-`new` value, no value or no fields, a field holds an
      expression, the handler reads another field or returns the error, the guard sits on the parameter line, or the
      class name has another value or key use
    When the rule runs with suggestions
    Then it reports `suggestRetryOnValue` with no suggestion

  # valid
  Scenario: safe retry-on-value variants keep their suggestion text
    Given the pattern with a local class used only by the op, a local class also named by an outside type, a member
      property of the class name, options without `retryOnError`, or an exported op const
    When the rule runs with suggestions
    Then suggestion `retryOnValue` deletes the class only when nothing else names it and writes the same text as before
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportWithSuggestions } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

const HEADER = "import { Duration, Effect, Schedule } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-schedule] two handlers are not the pattern',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1 }), { Retryable: (e) => e.outcome, Other: () => 0 });',
      ),
    ),
    options: [{ modernize: true }],
  },
  {
    name: '[migrate-schedule] handlers held in a variable are not the pattern',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1 }), handlers);',
      ),
    ),
    options: [{ modernize: true }],
  },
  {
    name: '[migrate-schedule] a retried call is not the pattern',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(make(), { times: 1 }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
  },
  {
    name: '[migrate-schedule] recover over another call is not the pattern',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(other(attempt, { times: 1 }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
  },
  {
    name: '[migrate-schedule] a handler that is not an arrow is not the pattern',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1 }), { Retryable: pick });',
      ),
    ),
    options: [{ modernize: true }],
  },
  {
    name: '[migrate-schedule] retry without options is not the pattern',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schedule] a spread recurs count is not convertible',
    code: withHeader('Effect.retry(x, Schedule.recurs(...n));'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] recurs with two arguments is not convertible',
    code: withHeader('Effect.retry(x, Schedule.recurs(3, 4));'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a spread exponential factor is not convertible',
    code: withHeader('Effect.retry(x, Schedule.exponential(10, ...f));'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] exponential with three arguments is not convertible',
    code: withHeader('Effect.retry(x, Schedule.exponential(10, 2, 3));'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] an exponential base that cannot be converted is a duration fallback',
    code: withHeader(
      'Effect.retry(x, { times: 2, schedule: Schedule.exponential(`${n} millis`) });',
    ),
    errors: [report('fallbackDuration')],
    output: null,
  },
  {
    name: '[migrate-schedule] a spread spaced delay is a duration fallback',
    code: withHeader('Effect.retry(x, Schedule.spaced(...d));'),
    errors: [report('fallbackDuration')],
    output: null,
  },
  {
    name: '[migrate-schedule] spaced with two arguments is not convertible',
    code: withHeader('Effect.retry(x, Schedule.spaced(10, 20));'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a member delay is kept as written',
    code: withHeader('Effect.retry(x, Schedule.spaced(config.delay));'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { policy: () => config.delay, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] a schedule member without a mapping',
    code: withHeader('Effect.retry(x, { times: 2, schedule: Schedule.fibonacci(10) });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a schedule held in a variable',
    code: withHeader('Effect.retry(x, policy);'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a schedule that is not a Schedule call',
    code: withHeader('Effect.retry(x, { times: 2, schedule: makeSchedule() });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a computed option key',
    code: withHeader("Effect.retry(x, { times: 2, ['schedule']: Schedule.spaced(10) });"),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a string option key',
    code: withHeader("Effect.retry(x, { 'times': 2 });"),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a spread in the options',
    code: withHeader('Effect.retry(x, { ...base });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] an unknown option key',
    code: withHeader('Effect.retry(x, { times: 2, limit: 3 });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] two options for the same slot',
    code: withHeader('Effect.retry(x, { times: 2, schedule: Schedule.recurs(3) });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a filter on repeat',
    code: withHeader('Effect.repeat(x, { times: 2, while: (n) => n < 3 });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] a filter without a count on retry',
    code: withHeader(
      'Effect.retry(x, { while: (e) => e.transient, schedule: Schedule.spaced(10) });',
    ),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] retry without options',
    code: withHeader('Effect.retry(x);'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] retry with an extra argument',
    code: withHeader('Effect.retry(x, { times: 2 }, extra);'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] repeat with a delay only',
    code: withHeader('Effect.repeat(x, Schedule.spaced(10));'),
    errors: [report('autoRepeat')],
    output: withHeader('repeat(x, { delay: 10 });'),
  },
  {
    name: '[migrate-schedule] retry with a bounded exponential policy and a filter',
    code: withHeader(
      'Effect.retry(x, { times: 3, schedule: Schedule.exponential(10, 3), while: (e) => e.transient });',
    ),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { times: 3, policy: exponential({ base: 10, factor: 3 }), retryOnError: (e) => e.transient });',
    ),
  },
  {
    name: '[migrate-schedule] retry with an exponential policy and no count',
    code: withHeader('Effect.retry(x, { schedule: Schedule.exponential(10) });'),
    errors: [report('autoRetry')],
    output: withHeader(
      'retry(x, { policy: exponential({ base: 10, factor: 2 }), retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] Schedule.fixed passed straight to retry',
    code: withHeader("Effect.retry(x, Schedule.fixed('1 second'));"),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] Schedule.fixed as the schedule option of repeat',
    code: withHeader('Effect.repeat(x, { times: 2, schedule: Schedule.fixed(10) });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] Schedule.fixed as an option of another call',
    code: withHeader('configure({ schedule: Schedule.fixed(10) });'),
    errors: [report('fallbackSchedule')],
    output: null,
  },
  {
    name: '[migrate-schedule] an unbound deadline inside a pass-through combinator',
    code: withHeader('Effect.retry(shield(timeout(x, 500)), { times: 1 });'),
    errors: [report('autoRetryIdempotent')],
    output: withHeader(
      'retry(idempotent(shield(timeout(x, 500))), { times: 1, retryOnError: () => true });',
    ),
  },
  {
    name: '[migrate-schedule] an unbound combinator that drops the deadline error',
    code: withHeader('Effect.retry(orElse(timeout(x, 500)), { times: 1 });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(orElse(timeout(x, 500)), { times: 1, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] an unbound deadline with a fallback',
    code: withHeader('Effect.retry(timeout(x, 500, g), { times: 1 });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(timeout(x, 500, g), { times: 1, retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] an inner Effect call keeps the fix for a later pass',
    code: withHeader('Effect.retry(Effect.sleep(10), { times: 1 });'),
    errors: [report('autoRetry')],
    output: null,
  },
  {
    name: '[migrate-schedule] the local fake error class is deleted with the rewrite',
    code: withHeader(
      lines(
        "class Retryable extends NamedError('Retryable') {}",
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
    name: '[migrate-schedule] the local class stays when a type outside the op names it',
    code: withHeader(
      lines(
        "class Retryable extends NamedError('Retryable') {}",
        'let seen: Retryable | undefined;',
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
              "class Retryable extends NamedError('Retryable') {}",
              'let seen: Retryable | undefined;',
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
    name: '[migrate-schedule] an exported class is not rewritten',
    code: withHeader(
      lines(
        "export class Retryable extends NamedError('Retryable') {}",
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a default-exported class is not rewritten',
    code: withHeader(
      lines(
        "export default class Retryable extends NamedError('Retryable') {}",
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] retry options held in a variable are not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, opts), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] an operand declared as a function is not rewritten',
    code: withHeader(
      lines(
        'function attempt() { return send(); }',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] an operand const that is not a call is not rewritten',
    code: withHeader(
      lines(
        'const attempt = other;',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] an operand built by another factory is not rewritten',
    code: withHeader(
      lines(
        'const attempt = make<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] an op with an expression body is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => fail(new Retryable({ outcome: 1 })));',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] an op that reads more of its context is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail, signal }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] an op without a context parameter is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async () => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] an op without a guard is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  await fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a guard with an else branch is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last })); else log(last);',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a guard with a block is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) { return fail(new Retryable({ outcome: last })); }',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a guard that fails with a built value is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(make(last));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a guard that fails without a value is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail();',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a guard whose error has no fields is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable());',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a field holding an expression is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last + 1 }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a handler that reads another field is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1 }), { Retryable: (e) => e.other });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a handler that returns the error is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1 }), { Retryable: (e) => e });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] a guard on the parameter line is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => { const last = await send(); if (isRetryable(last)) return fail(new Retryable({ outcome: last })); return last; });',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] another value use of the class is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
        'const kind = Retryable;',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] the class name as another object key is not rewritten',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
        'const table = { Retryable: 1 };',
      ),
    ),
    options: [{ modernize: true }],
    errors: [reportWithSuggestions('suggestRetryOnValue', [])],
    output: null,
  },
  {
    name: '[migrate-schedule] the class name as a member property is not a use',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 1, delay: 250, retryOnError: () => true }), { Retryable: (e) => e.outcome });',
        'const flag = meta.Retryable;',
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
              'const flag = meta.Retryable;',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-schedule] options without retryOnError keep every entry',
    code: withHeader(
      lines(
        'const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
        '  const last = await send();',
        '  if (isRetryable(last)) return fail(new Retryable({ outcome: last }));',
        '  return last;',
        '});',
        'export const out = recover(retry(attempt, { times: 2 }), { Retryable: (e) => e.outcome });',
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
              'export const out = retry(attempt, { times: 2, retryIf: (last) => isRetryable(last) });',
            ),
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[migrate-schedule] an exported op const is rewritten in place',
    code: withHeader(
      lines(
        'export const attempt = op<{ errors: Retryable }>()(async ({ fail }) => {',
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
              "export const attempt = op('attempt')(async () => {",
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
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

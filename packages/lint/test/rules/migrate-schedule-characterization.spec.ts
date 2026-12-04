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

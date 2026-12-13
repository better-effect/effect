import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

const HEADER = "import { Duration, Effect, Schedule } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const CORE_HEADER = `${HEADER}import { map, mapError, recover, timeout } from '@better-effect/core';\n`;

const withCore = (code: string): string => `${CORE_HEADER}${code}`;

const valid: ValidCase[] = [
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
];

const invalid: InvalidCase[] = [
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
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

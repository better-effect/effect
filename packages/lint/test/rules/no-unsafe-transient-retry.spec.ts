import { runRuleCases } from '../harness.ts';
import type { InvalidCase, RuleCases, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noUnsafeTransientRule } from '../../src/rules/no-unsafe-transient.ts';

const REPORT_MARK = /\{\{(\w+)\}\}/g;
const CORE = "import { airlock, isTransient, NamedError } from '@better-effect/core';";
const RETRY = "import { retry } from '@better-effect/schedule';";
const FATAL = "class Fatal extends NamedError('Fatal')<{}> { readonly transient = false; }";
const BUSY = "class Busy extends NamedError('Busy')<{}> { readonly transient = true; }";

const withoutMarks = (text: string): string => text.replaceAll(REPORT_MARK, '');

function reportsOf(rows: readonly string[], messageId: string): readonly ExpectedReport[] {
  return rows.flatMap((row, rowIndex) =>
    [...row.matchAll(REPORT_MARK)].map((mark) => {
      const column = withoutMarks(row.slice(0, mark.index)).length + 1;
      return reportAt(messageId, rowIndex + 1, column, { name: mark[1] });
    }),
  );
}

const quiet = (title: string, ...rows: readonly string[]): ValidCase => ({
  name: `${title} @D-169`,
  code: rows.join('\n'),
});

const reported = (title: string, messageId: string, ...rows: readonly string[]): InvalidCase => ({
  name: `${title} @D-169`,
  code: withoutMarks(rows.join('\n')),
  errors: reportsOf(rows, messageId),
  output: null,
});

const cases: RuleCases = {
  valid: [
    quiet(
      '[NUT-19] [regression] a retry that accepts every failure stays quiet when no class is unsafe to repeat',
      CORE,
      RETRY,
      BUSY,
      "class Unflagged extends NamedError('Unflagged')<{}> {}",
      "class Deadlock extends NamedError('Deadlock')<{}> { readonly transient = false; }",
      'retry(op, { times: 3, retryOnError: () => true });',
      'retry(op, { retryOnError: (error) => error instanceof Busy || true });',
      'retry(op, { times: 3 });',
      'retry(op);',
    ),
    quiet(
      '[NUT-20] [regression] a retry that is not the one of the schedule package stays quiet',
      CORE,
      RETRY,
      "import { retry as libraryRetry } from 'some-retry-lib';",
      "import { retry as coreRetry } from '@better-effect/core';",
      "import type { retry as typeRetry } from '@better-effect/schedule';",
      "import { type retry as inlineTypeRetry } from '@better-effect/schedule';",
      FATAL,
      "libraryRetry(op, { retryOnError: ['Fatal'] });",
      "coreRetry(op, { retryOnError: ['Fatal'] });",
      "typeRetry(op, { retryOnError: ['Fatal'] });",
      "inlineTypeRetry(op, { retryOnError: ['Fatal'] });",
      "function withParameter(retry) { return retry(op, { retryOnError: ['Fatal'] }); }",
      'function withLocal() {',
      '  const retry = (target, options) => options;',
      '  return retry(op, { retryOnError: () => true });',
      '}',
    ),
    quiet(
      '[NUT-21] [regression] a retry filter that is absent or that the syntax cannot place stays quiet',
      CORE,
      RETRY,
      FATAL,
      'const pick = (error) => error instanceof Fatal;',
      "const options = { retryOnError: ['Fatal'] };",
      'const retryOnError = pick;',
      'retry(op, { times: 3 });',
      'retry(op, { retryOnError: pick });',
      'retry(op, { retryOnError: makeChoice() });',
      'retry(op, { retryOnError: isTransient });',
      'retry(op, { retryOnError: (error) => !(error instanceof Fatal) });',
      'retry(op, { retryOnError });',
      "retry(op, { retryOnError: ['Fatal'], ...shared });",
      "retry(op, { retryOnError: ['Fatal'], [key]: 3 });",
      "retry(op, { [key]: ['Fatal'] });",
      'retry(op, options);',
    ),
    quiet(
      '[NUT-24] [regression] a deadlock name stays quiet when the retry does not show one statement',
      CORE,
      RETRY,
      'const gate = airlock({ classify });',
      'const load = airlock({ classify })(() => db.query(sql));',
      "retry(transaction(body), { retryOnError: ['DeadlockDetected'] });",
      "retry(unit, { retryOnError: ['DeadlockDetected'] });",
      "retry(airlock({ classify })(() => db.transaction(work)), { retryOnError: ['DeadlockDetected'] });",
      "retry(gate(() => db.query(sql)), { retryOnError: ['DeadlockDetected'] });",
      "retry(load, { retryOnError: ['DeadlockDetected'] });",
    ),
  ],
  invalid: [
    reported(
      '[NUT-16] a retry that accepts every failure reports the unsafe class of the file',
      'retryNotTransient',
      CORE,
      RETRY,
      BUSY,
      FATAL,
      'retry(op, { retryOnError: {{Fatal}}() => true });',
      'retry(op, { retryOnError: {{Fatal}}async (error) => true });',
      'retry(op, { retryOnError: {{Fatal}}function () { return true; } });',
      'retry(op, { retryOnError: {{Fatal}}(error) => error instanceof Busy || true });',
    ),
    reported(
      '[NUT-17] a retry filter that names an unsafe tag is reported on the tag',
      'retryNotTransient',
      CORE,
      RETRY,
      BUSY,
      FATAL,
      "retry(op, { retryOnError: {{Fatal}}'Fatal' });",
      "retry(op, { times: 3, retryOnError: ['Busy', {{Fatal}}'Fatal'] as const });",
      "retry(op, { retryOnError: (error) => error.name === {{Fatal}}'Fatal' });",
      "retry(op, { ['retryOnError']: [{{Fatal}}'Fatal'] });",
    ),
    reported(
      '[NUT-18] a retry filter that tests for an unsafe class or its base is reported on the class',
      'retryNotTransient',
      CORE,
      RETRY,
      FATAL,
      "class Base extends NamedError('Base')<{}> { readonly transient = true; }",
      'class Child extends Base { readonly transient = false; }',
      'retry(op, { retryOnError: (error) => error instanceof {{Fatal}}Fatal });',
      'retry(op, { retryOnError: (error) => error instanceof {{Child}}Base });',
    ),
    reported(
      '[NUT-22] a renamed, a namespace and a kit import of retry are followed',
      'retryNotTransient',
      CORE,
      "import { retry as again } from '@better-effect/schedule';",
      "import * as schedule from '@better-effect/schedule';",
      "import { retry } from '@better-effect/kit/schedule';",
      FATAL,
      "again(op, { retryOnError: [{{Fatal}}'Fatal'] });",
      "schedule.retry(op, { retryOnError: [{{Fatal}}'Fatal'] });",
      "retry(op, { retryOnError: [{{Fatal}}'Fatal'] });",
    ),
    reported(
      '[NUT-23] a deadlock name on a retry of one airlocked statement is reported',
      'retryDeadlock',
      CORE,
      RETRY,
      "retry(airlock({ classify })(() => db.query(sql)), { retryOnError: [{{DeadlockDetected}}'DeadlockDetected'] });",
    ),
    reported(
      '[NUT-25] an unsafe tag on an airlock and on the retry around it is reported once on each',
      'retryNotTransient',
      CORE,
      RETRY,
      FATAL,
      "retry(airlock({ classify, retryOnError: [{{Fatal}}'Fatal'] })(() => db.query(sql)), { retryOnError: [{{Fatal}}'Fatal'] });",
    ),
  ],
};

runRuleCases('no-unsafe-transient', noUnsafeTransientRule, cases, { hosts: ['eslint', 'oxlint'] });

import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

const HEADER = "import { Duration, Effect, Schedule } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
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
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

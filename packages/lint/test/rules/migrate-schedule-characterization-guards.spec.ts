import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

const HEADER = "import { Duration, Effect, Schedule } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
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
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

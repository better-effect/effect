import { expect, it } from '@rstest/core';
import { messagesOf } from '../../src/catalogue.ts';
import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';

const FILE = 'src/clients/payments.ts';
const CALL = 'unwrap(await run(job, {}))';
const SYNC_CALL = 'unwrap(last)';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const HEAD = lines(
  "import { airlock, airlockSync as door, op, run, unwrap } from '@better-effect/core';",
  'declare const last: never;',
  'const job = op()(async () => 1);',
  "const guard = airlock({ classify: () => 'defect' });",
);

const inCallback = (name: string, row: string, call: string, door: string): InvalidCase => {
  const reported: ExpectedReport = {
    ...reportAt('unwrapInAirlock', 5, row.indexOf(call) + 1, { door }),
    suggestions: [],
  };
  return { name, filename: FILE, code: lines(HEAD, row), errors: [reported], output: null };
};

const NESTED_OP = `export const nested = guard(async () => op()(async ({ use }) => ${CALL}));`;
const NESTED_FIXED = NESTED_OP.replace(CALL, 'await use(job)');
const OP_REPORT: ExpectedReport = {
  ...reportAt('unwrapInOp', 5, NESTED_OP.indexOf(CALL) + 1),
  suggestions: [{ messageId: 'useUse', output: lines(HEAD, NESTED_FIXED) }],
};

runRuleCases(
  'unwrap-at-edges',
  unwrapAtEdgesRule,
  {
    valid: [],
    invalid: [
      inCallback(
        '[UIA-01] an airlock callback inside an op body is named and gets no suggestion',
        `export const main = op()(async ({ use }) => use(guard(async () => ${CALL})));`,
        CALL,
        'airlock',
      ),
      inCallback(
        '[UIA-02] a renamed airlockSync inside an op body is named by its name in core',
        `export const main = op()(async () => door(() => ${SYNC_CALL}, () => undefined));`,
        SYNC_CALL,
        'airlockSync',
      ),
      {
        name: '[UIA-03][regression] an op body inside an airlock callback keeps the op message and its suggestion',
        filename: FILE,
        code: lines(HEAD, NESTED_OP),
        errors: [OP_REPORT],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

it('[UIA-04] the message names the door and does not tell the author to call use', () => {
  const message = messagesOf('unwrap-at-edges')['unwrapInAirlock'];
  expect(message).toBe(
    '`unwrap(...)` is called inside the callback of `{{door}}`; it throws the failure, and `{{door}}` takes each throw as an error of the wrapped call, so the typed failure is lost. Fix: check `result.kind` outside the callback of `{{door}}`, where the failure keeps its type, and keep only the third-party call inside it',
  );
});

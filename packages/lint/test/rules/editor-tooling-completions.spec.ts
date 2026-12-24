import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { nameYourOpsRule } from '../../src/rules/name-your-ops.ts';
import { noCommentsRule } from '../../src/rules/no-comments.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { op } from '@better-effect/core';";

const UNNAMED_EXPORT: ExpectedReport = {
  ...reportAt('unnamedOp', 2, 21),
  suggestions: [
    {
      messageId: 'nameFromBinding',
      output: lines(IMPORT, "export const load = op('load')(async () => 1)"),
    },
  ],
};

runRuleCases(
  'name-your-ops',
  nameYourOpsRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETCI-01] [regression] span name from export name (LS): an exported op with no name argument is reported and the export name is suggested',
        code: lines(IMPORT, 'export const load = op()(async () => 1)'),
        errors: [UNNAMED_EXPORT],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-comments',
  noCommentsRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETCI-02] [regression] effectDiagnosticsComment: a disable directive with no reason is reported',
        code: lines('// eslint-disable-next-line no-console', 'console.log(1);'),
        errors: [reportAt('directiveReason', 1, 1)],
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

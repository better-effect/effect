import { runRuleCases } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import { noFailWithoutReturnRule } from '../../src/rules/no-fail-without-return.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noNameClassMismatchRule } from '../../src/rules/no-name-class-mismatch.ts';
import { noRenamedApiRule } from '../../src/rules/no-renamed-api.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const CORE = "import { NamedError, op } from '@better-effect/core';";
const NOT_FOUND = "class NotFound extends NamedError('NotFound')<{ id: string }> {}";

const RUN_FLOATING = lines(
  "import { op, run } from '@better-effect/core';",
  'const job = op()(async () => 1);',
  "it('runs the job', async () => {",
  '  run(job, {});',
  '});',
);

runRuleCases(
  'no-name-class-mismatch',
  noNameClassMismatchRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-01] [regression] classSelfMismatch: a class whose declared name differs from its own name',
        code: lines(CORE, "class NotFound extends NamedError('Missing')<{ id: string }> {}"),
        errors: [
          reportWithSuggestions('tagMismatch', [
            { messageId: 'renameTag', output: lines(CORE, NOT_FOUND) },
          ]),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'] },
);

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-02] [regression] floatingEffect: an op run that nobody awaits',
        code: RUN_FLOATING,
        errors: [{ messageId: 'floatingCall' }],
        output: RUN_FLOATING.replace('  run(', '  await run('),
      },
      {
        name: '[ETC-03] [regression] floatingEffectInVitest: a test callback that runs an op nobody awaits',
        code: RUN_FLOATING,
        filename: 'job.spec.ts',
        errors: [{ messageId: 'floatingCall' }],
        output: RUN_FLOATING.replace('  run(', '  await run('),
      },
    ],
  },
  { hosts: ['eslint'] },
);

const NOT_RETURNED = lines(
  CORE,
  NOT_FOUND,
  'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
  '  fail(new NotFound({ id }));',
  '  return id;',
  '});',
);

runRuleCases(
  'no-fail-without-return',
  noFailWithoutReturnRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-04] [regression] missingReturnYieldStar: a failure that is built but not returned',
        code: NOT_RETURNED,
        errors: [{ messageId: 'failNotReturned' }],
        output: NOT_RETURNED.replace('  fail(', '  return fail('),
      },
    ],
  },
  { hosts: ['eslint'] },
);

const TAGGED = lines(
  "import { Tagged } from '@better-effect/core';",
  "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
);

runRuleCases(
  'no-renamed-api',
  noRenamedApiRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-05] [regression] outdatedApi: an import of a renamed core export',
        code: TAGGED,
        errors: [{ messageId: 'renamedApi' }, { messageId: 'renamedApi' }],
        output: TAGGED.replaceAll('Tagged', 'NamedError'),
      },
    ],
  },
  { hosts: ['eslint'] },
);

const THROWN = lines(
  CORE,
  NOT_FOUND,
  "export const find = op('find')(async () => {",
  "  throw new NotFound({ id: 'a' });",
  '});',
);

runRuleCases(
  'no-throw-in-op',
  noThrowInOpRule,
  {
    valid: [],
    invalid: [
      {
        name: '[ETC-06] [regression] missingEffectError: a thrown error class that the op spec does not declare',
        code: THROWN,
        errors: [
          reportWithSuggestions('throwInOp', [
            {
              messageId: 'returnFailAndDeclare',
              output: THROWN.replace("op('find')", "op<{ errors: NotFound }>('find')")
                .replace('async () =>', 'async ({ fail }) =>')
                .replace('throw new', 'return fail(new')
                .replace("'a' });", "'a' }));"),
            },
          ]),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'] },
);

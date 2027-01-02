import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noCatchAllInOpRule } from '../../src/rules/no-catch-all-in-op.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noGenericErrorRule } from '../../src/rules/no-generic-error.ts';
import { noNestedRunRule } from '../../src/rules/no-nested-run.ts';
import { noThrowingParseRule } from '../../src/rules/no-throwing-parse.ts';
import { noUnusedDepsRule } from '../../src/rules/no-unused-deps.ts';

const lines = (...rows: string[]): string => rows.join('\n');

function reported(
  messageId: string,
  line: number,
  column: number,
  suggestionId?: string,
  output?: string,
): ExpectedReport {
  const found = reportAt(messageId, line, column);
  if (suggestionId === undefined || output === undefined) return found;
  return { ...found, suggestions: [{ messageId: suggestionId, output }] };
}

function invalid(
  name: string,
  code: string,
  errors: readonly ExpectedReport[],
  filename?: string,
): InvalidCase {
  return {
    name,
    code,
    errors,
    output: null,
    ...(filename === undefined ? {} : { filename }),
  };
}

const VOID_SUCCESS = lines(
  "import { op } from '@better-effect/core';",
  'declare const ids: readonly string[];',
  'export function saveAll(): void {',
  '  ids.forEach((id) => op()(async () => id));',
  '}',
);

const RETURNED = lines(
  "import { op } from '@better-effect/core';",
  'export const load = op()(async ({ use }) => {',
  '  return op()(async () => 1);',
  '});',
);

const RETURNED_FIXED = lines(
  "import { op } from '@better-effect/core';",
  'export const load = op()(async ({ use }) => {',
  '  return await use(op()(async () => 1));',
  '});',
);

const CATCH_ERROR = lines(
  "import { op } from '@better-effect/core';",
  'export const load = op()(async () => {',
  '  try {',
  '    return 1;',
  '  } catch (error) {',
  "    return new Error('lost');",
  '  }',
  '});',
);

const FAIL_ERROR = lines(
  "import { fail, op } from '@better-effect/core';",
  'export const check = op()(async () => {',
  "  return fail(new Error('x'));",
  '});',
);

const OP = "import { op } from '@better-effect/core';";
const DB = 'interface Db { read(): Promise<string> }';
const CLOCK = 'interface Clock { now(): number }';

const UNUSED_DEP = lines(
  OP,
  DB,
  CLOCK,
  'export const load = op<{ deps: { db: Db; clock: Clock } }>()(async function load({ deps }) {',
  '  return deps.db.read();',
  '});',
);

const UNUSED_DEP_FIXED = lines(
  OP,
  DB,
  CLOCK,
  'export const load = op<{ deps: { db: Db } }>()(async function load({ deps }) {',
  '  return deps.db.read();',
  '});',
);

const NESTED_RUN = lines(
  "import { op, run } from '@better-effect/core';",
  'op()(async ({ use }) => {',
  '  const out = await run(sub, deps)',
  '  return out',
  '})',
);

const NESTED_RUN_FIXED = lines(
  "import { op, run } from '@better-effect/core';",
  'op()(async ({ use }) => {',
  '  const out = await use(sub)',
  '  return out',
  '})',
);

const PARSE = lines(
  "import { op } from '@better-effect/core';",
  "import { parse } from 'valibot';",
  "import { decode } from '@better-effect/schema';",
  'declare const User: unknown;',
  'declare const body: unknown;',
  'op()(async ({ use }) => {',
  '  const user = parse(User, body)',
  '  return user',
  '})',
);

const PARSE_FIXED = lines(
  "import { op } from '@better-effect/core';",
  "import { parse } from 'valibot';",
  "import { decode } from '@better-effect/schema';",
  'declare const User: unknown;',
  'declare const body: unknown;',
  'op()(async ({ use }) => {',
  '  const user = await use(decode(User)(body))',
  '  return user',
  '})',
);

const CATCH_ALL = lines(
  "import { NamedError, op } from '@better-effect/core';",
  "class Upstream extends NamedError('Upstream')<{ reason: string }> {}",
  'const fetchA = op()(async () => 1);',
  'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  '  try {',
  '    return await use(fetchA);',
  '  } catch (e) {',
  '    return fail(new Upstream({ reason: String(e) }));',
  '  }',
  '});',
);

const CATCH_ALL_FIXED = lines(
  "import { NamedError, op } from '@better-effect/core';",
  "class Upstream extends NamedError('Upstream')<{ reason: string }> {}",
  'const fetchA = op()(async () => 1);',
  'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  '  try {',
  '    return await use(fetchA);',
  '  } catch (e) {',
  "    if (!(e instanceof Error && e.name === 'Error')) throw e;",
  '    return fail(new Upstream({ reason: String(e) }));',
  '  }',
  '});',
);

const APP = 'src/sample.ts';

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  {
    valid: [],
    invalid: [
      invalid(
        '[ETA-01] [regression] effectInVoidSuccess: no-floating-op reports an op built in a forEach callback',
        VOID_SUCCESS,
        [reported('floatingOp', 4, 23)],
      ),
      invalid(
        '[ETA-02] [regression] returnEffectInGen: no-floating-op reports an op returned from an op body',
        RETURNED,
        [reported('returnedOp', 3, 10, 'awaitUse', RETURNED_FIXED)],
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-generic-error',
  noGenericErrorRule,
  {
    valid: [],
    invalid: [
      invalid(
        '[ETA-03] [regression] globalErrorInEffectCatch: no-generic-error reports a bare Error that a catch handler builds',
        CATCH_ERROR,
        [reported('genericError', 6, 12)],
        APP,
      ),
      invalid(
        '[ETA-04] [regression] globalErrorInEffectFailure: no-generic-error reports a bare Error passed to fail',
        FAIL_ERROR,
        [reported('genericError', 3, 15)],
        APP,
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-unused-deps',
  noUnusedDepsRule,
  {
    valid: [],
    invalid: [
      invalid(
        '[ETA-05] [regression] leakingRequirements: no-unused-deps reports a dep that the body never reads',
        UNUSED_DEP,
        [reported('unusedDep', 4, 42, 'unusedDep', UNUSED_DEP_FIXED)],
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-nested-run',
  noNestedRunRule,
  {
    valid: [],
    invalid: [
      invalid(
        '[ETA-06] [regression] runEffectInsideEffect: no-nested-run reports a fresh run inside an op body',
        NESTED_RUN,
        [reported('nestedRun', 3, 21, 'useSub', NESTED_RUN_FIXED)],
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-throwing-parse',
  noThrowingParseRule,
  {
    valid: [],
    invalid: [
      invalid(
        '[ETA-07] [regression] schemaSyncInEffect: no-throwing-parse reports a throwing valibot parse in an op body',
        PARSE,
        [reported('throwingParse', 7, 16, 'useDecode', PARSE_FIXED)],
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-catch-all-in-op',
  noCatchAllInOpRule,
  {
    valid: [],
    invalid: [
      invalid(
        '[ETA-08] [regression] tryCatchInEffectGen: no-catch-all-in-op reports a catch that turns every error into a failure',
        CATCH_ALL,
        [reported('catchAllToFailure', 7, 5, 'narrowByName', CATCH_ALL_FIXED)],
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

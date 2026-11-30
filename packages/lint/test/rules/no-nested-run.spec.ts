/*
# yagni-effect/no-nested-run

Enforcer rule, phase 3 (catalogue #7; QG-10 guarantee G2, DL-next-f). Inside an op body, a sub-op is run with `await use(sub)`: `use` shares the parent's abort signal, clock, deps and ending rules and checks that the sub-op's errors and deps are declared by the parent. `run(sub, deps)` starts a fresh, unrelated call: the signal, the clock and the deps are lost, and the result is a flat outcome instead of the value. The edges of the program (a Lambda handler, `main`, a test) are the only places that call `run`.

Rule contract:
- Severity `error` (catalogue row `no-nested-run`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax-subset`: pure syntax, no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`, never autofix: `use` changes the result from an Outcome to the plain value, and drops the second and third argument of `run` (deps and options are inherited), so a person reviews it.
- Message id `nestedRun`, reported on the `run(...)` call expression (start at the callee). Text (catalogue): "`run(...)` inside an op starts a fresh call that loses the signal, clock and deps. Fix: Call the sub-op with `await use(sub)`".
- Recognised call: callee is `run` imported from `@better-effect/core` (aliases and namespace members such as `core.run` followed), lexically inside the body function of an `op(...)(...)` call (`op` from `@better-effect/core`), including nested functions in that body. For a nested op, the innermost body counts; one report per call.
- Suggestion ids: `useSub` replaces the call `run(sub, ...)` with `use(sub)` when the call is the direct operand of `await` and `use` is a destructured context binding in scope; `useSubAddBinding` does the same and also adds `use` to the destructured context parameter; when the context is taken as a whole parameter `ctx`, the only suggestion is `ctx.use(sub)`. No suggestion when the call is not awaited, or when `run` is called with spread arguments or no arguments.
- Exempt by location: files whose path has a directory named in the option `airlockDirs` (default constant `DEFAULT_AIRLOCK_DIRS = ['airlocks']`: the inbound recipes such as `airlocks/lambda.ts` call `run`), and any code outside op bodies (module top level, plain functions, handlers, `main`, tests). A custom `airlockDirs` replaces the default.
- Not reported: a `run` from another library or defined locally, a shadowing local binding named `run`.

```gherkin
@rule:no-nested-run @phase3 @catalogue:7 @enforcer
Feature: yagni-effect/no-nested-run

  Background:
    Given the rule "yagni-effect/no-nested-run" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "op" and "run" are imported from "@better-effect/core"

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: run of a sub-op inside an op body
    Given the source
      """ts
      op()(async ({ use }) => {
        const out = await run(sub, deps)
        return out
      })
      """
    When the rule runs
    Then it reports nestedRun at 2:21 covering "run(sub, deps)"
    And applying suggestion useSub gives
      """ts
      op()(async ({ use }) => {
        const out = await use(sub)
        return out
      })
      """
    And no autofix is applied by --fix

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: use is not destructured yet, the suggestion adds it
    Given the source
      """ts
      op()(async ({ signal }) => {
        await run(sub, deps, { signal })
      })
      """
    When the rule runs
    Then it reports nestedRun at 2:9 covering "run(sub, deps, { signal })"
    And applying suggestion useSubAddBinding gives
      """ts
      op()(async ({ signal, use }) => {
        await use(sub)
      })
      """

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: context taken as a whole parameter
    Given the source
      """ts
      op()(async (ctx) => {
        await run(sub, deps)
      })
      """
    When the rule runs
    Then it reports nestedRun at 2:9 covering "run(sub, deps)"
    And the only suggestion offered rewrites to "await ctx.use(sub)"

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: a call that is not awaited is reported without a suggestion
    Given the source
      """ts
      op()(async ({ use }) => {
        const pending = run(sub, deps)
        return pending
      })
      """
    When the rule runs
    Then it reports nestedRun at 2:19 covering "run(sub, deps)"
    And no suggestion is offered

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: a call in a nested function of the op body is still inside the op
    Given the source
      """ts
      op()(async ({ use }) => {
        for (const item of items) {
          await Promise.all([1].map(async () => await run(handle(item), deps)))
        }
      })
      """
    When the rule runs
    Then it reports nestedRun at 3:49 covering "run(handle(item), deps)"
    And applying suggestion useSub gives a call "use(handle(item))"

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: an op nested in an op reports each call once
    Given the source
      """ts
      op()(async ({ use }) => {
        const inner = op()(async ({ use }) => {
          await run(a, deps)
        })
        await run(b, deps)
      })
      """
    When the rule runs
    Then it reports nestedRun at 3:11 covering "run(a, deps)"
    And it reports nestedRun at 5:9 covering "run(b, deps)"

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: run reached through an alias or a namespace member
    Given "run" is imported as "import { run as execute } from '@better-effect/core'"
    And the source
      """ts
      op()(async ({ use }) => {
        await execute(a, deps)
        await core.run(b, deps)
      })
      """
    When the rule runs
    Then it reports nestedRun at 2:9 covering "execute(a, deps)"
    And it reports nestedRun at 3:9 covering "core.run(b, deps)"

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: run in a Lambda handler of an inbound airlock file is valid
    Given the file under lint is "src/airlocks/lambda.ts"
    And the source
      """ts
      export const handler = async (event: unknown, context: LambdaContext) => {
        const outcome = await run(route(event), deps)
        return toResponse(outcome)
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: run inside an op body in a file under the airlocks folder is exempt
    Given the file under lint is "src/airlocks/lambda.ts"
    And the source
      """ts
      export const wrapper = op()(async () => {
        await run(sub, deps)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: the airlockDirs option replaces the exempt folder name
    Given the rule option { airlockDirs: ['edges'] }
    And the file under lint is "src/airlocks/lambda.ts"
    And the source
      """ts
      export const wrapper = op()(async ({ use }) => {
        await run(sub, deps)
      })
      """
    When the rule runs
    Then it reports nestedRun at 2:9 covering "run(sub, deps)"

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: run in a plain function, at module top level or in main is valid
    Given the source
      """ts
      const top = await run(program, deps)
      export async function main() {
        const outcome = await run(program, deps)
        if (outcome.kind !== 'ok') process.exitCode = 1
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: a run function from another library is valid
    Given "run" is imported from "some-task-runner"
    And the source
      """ts
      op()(async ({ use }) => {
        await run(task)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: a local variable named run shadows the import
    Given the source
      """ts
      op()(async ({ use }) => {
        const run = (n: number) => n + 1
        return run(1)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-nested-run @phase3 @catalogue:7
  Scenario: use inside an op body is valid
    Given the source
      """ts
      op()(async ({ use }) => {
        return await use(sub)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { airlockDirs: 'airlocks' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: applying the suggestion makes a second pass clean
    Given the source
      """ts
      op()(async ({ use }) => {
        await run(sub, deps)
      })
      """
    When the rule runs and suggestion useSub is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-nested-run @phase3 @catalogue:7
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      op()(async ({ use }) => {
        await run(sub, deps)
      })
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports nestedRun at 2:9 covering "run(sub, deps)" with the same message text
    And hosts that apply suggestions offer useSub with the same replacement text
    And no host crashes or needs type information

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { DEFAULT_AIRLOCK_DIRS, noNestedRunRule } from '../../src/rules/no-nested-run.ts';

// The rule has no autofix (`output: null`): the fixes are the editor suggestions `useSub` and `useSubAddBinding`,
// whose outputs are checked per report; a call that is not awaited is reported without suggestions (the
// `suggestions` key is omitted). The feature shows each source without its import line (stated in the Background);
// every case prepends it (`head`) and the positions below are the feature's positions shifted by the head length.
// Reading of the feature where its tags and its contract differ: the whole-context parameter `ctx` offers the
// single suggestion `useSub` (rewrite to `ctx.use(sub)`); the nested-op and alias scenarios are `@fix:none` in
// their tags but their calls are awaited with `use` in scope, so the contract's suggestion `useSub` is expected.
// Scenarios that depend on the file path set `filename`. The option scenario runs through the ESLint `Linter`
// (`support/options.ts`). Syntax-subset, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { op, run } from '@better-effect/core';"];

type SuggestionId = 'useSub' | 'useSubAddBinding';

/** Expected `nestedRun` report at the feature's position; `fixes` is the list of suggestion outputs (body only). */
function nested(
  head: readonly string[],
  line: number,
  column: number,
  fixes: ReadonlyArray<readonly [SuggestionId, readonly string[]]> = [],
): ExpectedReport {
  return {
    messageId: 'nestedRun',
    line: head.length + line,
    column,
    ...(fixes.length === 0
      ? {}
      : {
          suggestions: fixes.map(([messageId, output]) => ({
            messageId,
            output: lines(...head, ...output),
          })),
        }),
  };
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: readonly ExpectedReport[],
  extra: { readonly options?: unknown[]; readonly filename?: string } = {},
): InvalidCase {
  return {
    name: `[no-nested-run] ${name}`,
    code: lines(...head, ...body),
    ...extra,
    errors,
    output: null,
  };
}

function valid1(
  name: string,
  body: readonly string[],
  extra: { readonly head?: readonly string[]; readonly filename?: string } = {},
): ValidCase {
  return {
    name: `[no-nested-run] ${name}`,
    code: lines(...(extra.head ?? HEAD), ...body),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  valid1(
    'run in a Lambda handler of an inbound airlock file is valid',
    [
      'export const handler = async (event: unknown, context: LambdaContext) => {',
      '  const outcome = await run(route(event), deps)',
      '  return toResponse(outcome)',
      '}',
    ],
    { filename: 'src/airlocks/lambda.ts' },
  ),
  valid1(
    'run inside an op body in a file under the airlocks folder is exempt',
    ['export const wrapper = op()(async () => {', '  await run(sub, deps)', '})'],
    { filename: 'src/airlocks/lambda.ts' },
  ),
  valid1('run in a plain function, at module top level or in main is valid', [
    'const top = await run(program, deps)',
    'export async function main() {',
    '  const outcome = await run(program, deps)',
    "  if (outcome.kind !== 'ok') process.exitCode = 1",
    '}',
  ]),
  valid1(
    'a run function from another library is valid',
    ['op()(async ({ use }) => {', '  await run(task)', '})'],
    {
      head: [
        "import { op } from '@better-effect/core';",
        "import { run } from 'some-task-runner';",
      ],
    },
  ),
  valid1('a local variable named run shadows the import', [
    'op()(async ({ use }) => {',
    '  const run = (n: number) => n + 1',
    '  return run(1)',
    '})',
  ]),
  valid1('use inside an op body is valid', [
    'op()(async ({ use }) => {',
    '  return await use(sub)',
    '})',
  ]),
  valid1('applying the suggestion makes a second pass clean', [
    'op()(async ({ use }) => {',
    '  await use(sub)',
    '})',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'run of a sub-op inside an op body',
    HEAD,
    ['op()(async ({ use }) => {', '  const out = await run(sub, deps)', '  return out', '})'],
    [
      nested(HEAD, 2, 21, [
        [
          'useSub',
          ['op()(async ({ use }) => {', '  const out = await use(sub)', '  return out', '})'],
        ],
      ]),
    ],
  ),
  invalid1(
    'use is not destructured yet, the suggestion adds it',
    HEAD,
    ['op()(async ({ signal }) => {', '  await run(sub, deps, { signal })', '})'],
    [
      nested(HEAD, 2, 9, [
        ['useSubAddBinding', ['op()(async ({ signal, use }) => {', '  await use(sub)', '})']],
      ]),
    ],
  ),
  invalid1(
    'context taken as a whole parameter',
    HEAD,
    ['op()(async (ctx) => {', '  await run(sub, deps)', '})'],
    [nested(HEAD, 2, 9, [['useSub', ['op()(async (ctx) => {', '  await ctx.use(sub)', '})']]])],
  ),
  invalid1(
    'a call that is not awaited is reported without a suggestion',
    HEAD,
    ['op()(async ({ use }) => {', '  const pending = run(sub, deps)', '  return pending', '})'],
    [nested(HEAD, 2, 19)],
  ),
  invalid1(
    'a call in a nested function of the op body is still inside the op',
    HEAD,
    [
      'op()(async ({ use }) => {',
      '  for (const item of items) {',
      '    await Promise.all([1].map(async () => await run(handle(item), deps)))',
      '  }',
      '})',
    ],
    [
      nested(HEAD, 3, 49, [
        [
          'useSub',
          [
            'op()(async ({ use }) => {',
            '  for (const item of items) {',
            '    await Promise.all([1].map(async () => await use(handle(item))))',
            '  }',
            '})',
          ],
        ],
      ]),
    ],
  ),
  invalid1(
    'an op nested in an op reports each call once',
    HEAD,
    [
      'op()(async ({ use }) => {',
      '  const inner = op()(async ({ use }) => {',
      '    await run(a, deps)',
      '  })',
      '  await run(b, deps)',
      '})',
    ],
    [
      nested(HEAD, 3, 11, [
        [
          'useSub',
          [
            'op()(async ({ use }) => {',
            '  const inner = op()(async ({ use }) => {',
            '    await use(a)',
            '  })',
            '  await run(b, deps)',
            '})',
          ],
        ],
      ]),
      nested(HEAD, 5, 9, [
        [
          'useSub',
          [
            'op()(async ({ use }) => {',
            '  const inner = op()(async ({ use }) => {',
            '    await run(a, deps)',
            '  })',
            '  await use(b)',
            '})',
          ],
        ],
      ]),
    ],
  ),
  invalid1(
    'run reached through an alias or a namespace member',
    [
      "import { op, run as execute } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
    ],
    ['op()(async ({ use }) => {', '  await execute(a, deps)', '  await core.run(b, deps)', '})'],
    [
      nested(
        [
          "import { op, run as execute } from '@better-effect/core';",
          "import * as core from '@better-effect/core';",
        ],
        2,
        9,
        [
          [
            'useSub',
            ['op()(async ({ use }) => {', '  await use(a)', '  await core.run(b, deps)', '})'],
          ],
        ],
      ),
      nested(
        [
          "import { op, run as execute } from '@better-effect/core';",
          "import * as core from '@better-effect/core';",
        ],
        3,
        9,
        [
          [
            'useSub',
            ['op()(async ({ use }) => {', '  await execute(a, deps)', '  await use(b)', '})'],
          ],
        ],
      ),
    ],
  ),
  invalid1(
    'the airlockDirs option replaces the exempt folder name',
    HEAD,
    ['export const wrapper = op()(async ({ use }) => {', '  await run(sub, deps)', '})'],
    [
      nested(HEAD, 2, 9, [
        ['useSub', ['export const wrapper = op()(async ({ use }) => {', '  await use(sub)', '})']],
      ]),
    ],
    { options: [{ airlockDirs: ['edges'] }], filename: 'src/airlocks/lambda.ts' },
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    HEAD,
    ['op()(async ({ use }) => {', '  await run(sub, deps)', '})'],
    [nested(HEAD, 2, 9, [['useSub', ['op()(async ({ use }) => {', '  await use(sub)', '})']]])],
  ),
];

runRuleCases('no-nested-run', noNestedRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-nested-run options', () => {
  it('[no-nested-run] the exported default is the documented folder name', () => {
    expect(DEFAULT_AIRLOCK_DIRS).toEqual(['airlocks']);
  });

  it('[no-nested-run] a valid option value is accepted', () => {
    expect(acceptsOptions('no-nested-run', noNestedRunRule, [{ airlockDirs: ['edges'] }])).toBe(
      true,
    );
  });

  it('[no-nested-run] an invalid option value is rejected by the schema', () => {
    expect(acceptsOptions('no-nested-run', noNestedRunRule, [{ airlockDirs: 'airlocks' }])).toBe(
      false,
    );
  });
});

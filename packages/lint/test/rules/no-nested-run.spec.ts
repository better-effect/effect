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
    expect(DEFAULT_AIRLOCK_DIRS).toStrictEqual(['airlocks']);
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

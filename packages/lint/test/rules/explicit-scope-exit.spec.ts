import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { explicitScopeExitRule } from '../../src/rules/explicit-scope-exit.ts';

// The rule has no autofix (`output: null`): the fixes are the two editor suggestions `addOnExitAbort` (first)
// and `addOnExitJoin` (second), whose outputs are checked per report. The feature shows each source without its
// import line (stated in the Background); every case prepends it (`head`) and the positions below are the
// feature's positions shifted by the head length. Where the feature shows the output of one suggestion only, the
// other is that output with the mode word swapped. The call without arguments is reported without suggestions
// (the `suggestions` key is omitted). Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { scope } from '@better-effect/core';"];

type Mode = 'abort' | 'join';

function swap(output: string, shown: Mode): string {
  const other: Mode = shown === 'abort' ? 'join' : 'abort';
  return output.replace(`onExit: '${shown}'`, `onExit: '${other}'`);
}

/** Expected `missingOnExit` report at the feature's position with both suggestions (outputs given without head). */
function missing(
  head: readonly string[],
  line: number,
  column: number,
  output: readonly string[],
  shown: Mode = 'abort',
): ExpectedReport {
  const text = lines(...head, ...output);
  const abort = shown === 'abort' ? text : swap(text, shown);
  const join = shown === 'join' ? text : swap(text, shown);
  return {
    messageId: 'missingOnExit',
    line: head.length + line,
    column,
    suggestions: [
      { messageId: 'addOnExitAbort', output: abort },
      { messageId: 'addOnExitJoin', output: join },
    ],
  };
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: readonly ExpectedReport[],
): InvalidCase {
  return {
    name: `[explicit-scope-exit] ${name}`,
    code: lines(...head, ...body),
    errors,
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[explicit-scope-exit] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('onExit already stated is valid', [
    "await scope(body, { onExit: 'abort' })",
    "await scope(body, { abandonAfter: 1_000, onExit: 'join' })",
    "await scope(body, { 'onExit': 'abort' })",
  ]),
  valid1('an options identifier or other expression is valid, the rule cannot know', [
    'await scope(body, options)',
    'await scope(body, pick())',
    'await scope(body, { ...base })',
  ]),
  valid1('an onExit value that is not a known mode is left to the compiler', [
    'await scope(body, { onExit: mode })',
  ]),
  valid1(
    'a scope function from another library is valid',
    ['await scope(body)'],
    ["import { scope } from 'some-other-lib';"],
  ),
  valid1(
    'a local function or method named scope is valid',
    ['function scope(fn: () => void) { fn() }', 'scope(() => {})', 'registry.scope(() => {})'],
    [],
  ),
  valid1('applying a suggestion makes a second pass clean', [
    "await scope(body, { onExit: 'abort' })",
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'scope without options',
    HEAD,
    ['await scope(async (s) => {', '  s.spawn(refresh)', '})'],
    [
      missing(HEAD, 1, 7, [
        'await scope(async (s) => {',
        '  s.spawn(refresh)',
        "}, { onExit: 'abort' })",
      ]),
    ],
  ),
  invalid1(
    'a one-line body keeps the call on one line',
    HEAD,
    ['const r = await scope(async (s) => s.spawn(job))'],
    [
      missing(HEAD, 1, 17, [
        "const r = await scope(async (s) => s.spawn(job), { onExit: 'abort' })",
      ]),
    ],
  ),
  invalid1(
    'a trailing comma after the first argument is kept',
    HEAD,
    ['await scope(', '  body,', ')'],
    [missing(HEAD, 1, 7, ['await scope(', "  body, { onExit: 'join' },", ')'], 'join')],
  ),
  invalid1(
    'an options literal with other keys gets onExit first',
    HEAD,
    ['await scope(body, { abandonAfter: 5_000 })'],
    [missing(HEAD, 1, 7, ["await scope(body, { onExit: 'abort', abandonAfter: 5_000 })"])],
  ),
  invalid1(
    'a multi-line options literal gets a new first line with the same indentation',
    HEAD,
    ['await scope(body, {', '  abandonAfter: 5_000,', '})'],
    [
      missing(
        HEAD,
        1,
        7,
        ['await scope(body, {', "  onExit: 'join',", '  abandonAfter: 5_000,', '})'],
        'join',
      ),
    ],
  ),
  invalid1(
    'an empty options literal is filled in',
    HEAD,
    ['await scope(body, {})'],
    [missing(HEAD, 1, 7, ["await scope(body, { onExit: 'abort' })"])],
  ),
  invalid1(
    'scope called without arguments is reported without suggestions',
    HEAD,
    ['await scope()'],
    [{ messageId: 'missingOnExit', line: HEAD.length + 1, column: 7 }],
  ),
  invalid1(
    'scope reached through an alias or a namespace member',
    [
      "import { scope as nursery } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
    ],
    ['await nursery(body)', 'await core.scope(body)'],
    [
      missing(
        [
          "import { scope as nursery } from '@better-effect/core';",
          "import * as core from '@better-effect/core';",
        ],
        1,
        7,
        ["await nursery(body, { onExit: 'abort' })", 'await core.scope(body)'],
      ),
      missing(
        [
          "import { scope as nursery } from '@better-effect/core';",
          "import * as core from '@better-effect/core';",
        ],
        2,
        7,
        ['await nursery(body)', "await core.scope(body, { onExit: 'abort' })"],
      ),
    ],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    HEAD,
    ['await scope(body)'],
    [missing(HEAD, 1, 7, ["await scope(body, { onExit: 'abort' })"])],
  ),
];

runRuleCases(
  'explicit-scope-exit',
  explicitScopeExitRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

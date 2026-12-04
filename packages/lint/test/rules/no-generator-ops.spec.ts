import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noGeneratorOpsRule } from '../../src/rules/no-generator-ops.ts';

// The rule is syntax-only and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import lines (stated in the Background); every case prepends them (`head`) and
// the positions below are the feature's positions shifted by the head length. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const OP = ["import { op } from '@better-effect/core';"];
const EFFECT = ["import { Effect } from 'effect';"];

/** Expected report at the feature's 1-based position (line counted without the head). */
function at(
  head: readonly string[],
  messageId: 'generatorOp' | 'effectGen',
  line: number,
  column: number,
): ExpectedReport {
  return reportAt(messageId, head.length + line, column);
}

function invalid1(
  name: string,
  head: readonly string[],
  body: readonly string[],
  errors: ReadonlyArray<readonly ['generatorOp' | 'effectGen', number, number]>,
): InvalidCase {
  return {
    name: `[no-generator-ops] ${name}`,
    code: lines(...head, ...body),
    errors: errors.map(([id, line, column]) => at(head, id, line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-generator-ops] an unrelated generator is valid',
    code: lines(
      ...OP,
      'function* range(n: number) {',
      '  for (let i = 0; i < n; i += 1) yield i',
      '}',
      'class Tree { *[Symbol.iterator]() { yield 1 } }',
    ),
  },
  {
    name: '[no-generator-ops] a generator nested inside an async op body is valid',
    code: lines(
      ...OP,
      'op()(async ({ use }) => {',
      '  const ids = [...range(3)]',
      '  function* range(n: number) { yield n }',
      '  return ids',
      '})',
    ),
  },
  {
    name: '[no-generator-ops] an async function op body is valid',
    code: lines(
      ...OP,
      'op()(async ({ use }) => {',
      '  const user = await use(loadUser)',
      '  return user',
      '})',
    ),
  },
  {
    name: '[no-generator-ops] an op or Effect that is not from better-effect or effect is valid',
    code: lines(
      "import { op } from 'some-other-lib'",
      'const Effect = { gen(body: unknown) { return body } }',
      'op()(function* () {})',
      'Effect.gen(function* () {})',
    ),
  },
  {
    name: '[no-generator-ops] an op body passed by identifier is not followed',
    code: lines(...OP, 'function* body() {}', 'op()(body)'),
  },
  {
    name: '[no-generator-ops] generator text in a comment or a string is valid',
    code: lines(...OP, '// op()(function* () {})', "const s = 'Effect.gen(function* () {})'"),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'a generator function is the op body',
    OP,
    ['op()(function* ({ use }) {', '  yield* use(loadUser)', '})'],
    [['generatorOp', 1, 6]],
  ),
  invalid1(
    'an async generator is the op body',
    OP,
    ['op()(async function* ({ use }) {', '  yield 1', '})'],
    [['generatorOp', 1, 6]],
  ),
  invalid1(
    'an op with a spec type argument and a named generator expression',
    OP,
    [
      'export const getUser = op<{ errors: NotFound }>()(function* body() {',
      '  yield* use(loadUser)',
      '})',
    ],
    [['generatorOp', 1, 51]],
  ),
  invalid1(
    'op reached through an alias or a namespace member',
    [
      "import { op as makeOp } from '@better-effect/core'",
      "import * as core from '@better-effect/core'",
    ],
    ['makeOp()(function* () {})', 'core.op()(function* () {})'],
    [
      ['generatorOp', 1, 10],
      ['generatorOp', 2, 11],
    ],
  ),
  invalid1(
    'an Effect generator leftover points to the migration',
    EFFECT,
    [
      'const program = Effect.gen(function* () {',
      '  const user = yield* getUser',
      '  return user',
      '})',
    ],
    [['effectGen', 1, 17]],
  ),
  invalid1(
    'Effect.fn and the curried named form are one report each',
    EFFECT,
    ["const a = Effect.fn('a')(function* () {})", 'const b = Effect.fnUntraced(function* () {})'],
    [
      ['effectGen', 1, 11],
      ['effectGen', 2, 11],
    ],
  ),
  invalid1(
    'Effect imported by alias or from the module path is followed',
    ["import { gen as run2 } from 'effect/Effect'", "import { Effect as Fx } from 'effect'"],
    ['const a = run2(function* () {})', 'const b = Fx.gen(function* () {})'],
    [
      ['effectGen', 1, 11],
      ['effectGen', 2, 11],
    ],
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    OP,
    ['op()(function* () {})'],
    [['generatorOp', 1, 6]],
  ),
];

runRuleCases(
  'no-generator-ops',
  noGeneratorOpsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

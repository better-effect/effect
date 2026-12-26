import { expect, it } from '@rstest/core';
import { rowOf } from '../../src/catalogue.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { CLASSES, lines, rule } from '../support/no-throw-in-op.ts';

const PRELUDE: readonly string[] = [...CLASSES, "import { panic } from '@better-effect/core';"];

const OPEN = 'export const find = op<{ errors: NotFound }>()(async () => {';
const OPEN_WITH_FAIL = 'export const find = op<{ errors: NotFound }>()(async ({ fail }) => {';
const LOCAL_BUILDER = 'type LocalBuilder = <Spec>() => (body: () => Promise<Spec>) => void;';

function panicked(line: number, column: number, output?: string): ExpectedReport {
  return {
    messageId: 'panicInOp',
    line,
    column,
    suggestions: output === undefined ? [] : [{ messageId: 'returnFail', output }],
  };
}

const valid: ValidCase[] = [
  {
    name: '[PDP-01][no-throw-in-op][DL-122][regression] a panic of an abort reason or of a caught value is accepted',
    code: lines(
      ...PRELUDE,
      'declare function risky(): Promise<string>;',
      'export const stop = op<{ errors: NotFound }>()(async ({ signal }) => {',
      '  if (signal.aborted) panic(signal.reason);',
      '  return id;',
      '});',
      'export const load = op<{ errors: NotFound }>()(async () => {',
      '  try {',
      '    return await risky();',
      '  } catch (error) {',
      '    return panic(error);',
      '  }',
      '});',
    ),
  },
  {
    name: '[PDP-02][no-throw-in-op][DL-122][regression] a panic of a class that the op does not declare is accepted',
    code: lines(
      ...PRELUDE,
      'export const bare = op()(async () => panic(new NotFound({ id })));',
      'export const other = op<{ errors: Gone }>()(async () => panic(new NotFound({ id })));',
    ),
  },
  {
    name: '[PDP-03][no-throw-in-op][DL-122][regression] a panic in a nested function or outside an op is accepted',
    code: lines(
      ...PRELUDE,
      OPEN,
      '  [id].forEach(() => panic(new NotFound({ id })));',
      '  return id;',
      '});',
      'export const stop = (): never => panic(new NotFound({ id }));',
    ),
  },
  {
    name: '[PDP-04][no-throw-in-op][DL-122][regression] a local panic or a local class with the declared name is accepted',
    code: lines(
      ...PRELUDE,
      'export const build = (panic: (failure: unknown) => never) =>',
      '  op<{ errors: NotFound }>()(async () => panic(new NotFound({ id })));',
      OPEN,
      "  class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      '  return panic(new NotFound({ id }));',
      '});',
    ),
  },
  {
    name: '[PDP-05][no-throw-in-op][DL-122][regression] a spec behind a type name and a panic with no argument are accepted',
    code: lines(
      ...PRELUDE,
      'type Spec = { errors: NotFound };',
      'export const named = op<Spec>()(async () => panic(new NotFound({ id })));',
      'export const empty = op<{ errors: NotFound }>()(async () => panic());',
    ),
  },
  {
    name: '[PDP-13][no-throw-in-op][DL-122] a panic in a body passed to a parameter that hides the imported `op` is accepted',
    code: lines(
      ...PRELUDE,
      LOCAL_BUILDER,
      'export const build = (op: LocalBuilder) =>',
      '  op<{ errors: NotFound }>()(async () => panic(new NotFound({ id })));',
    ),
  },
  {
    name: '[PDP-14][no-throw-in-op][DL-122] a panic in a body passed to a local constant that hides the imported `op` is accepted',
    code: lines(
      ...PRELUDE,
      LOCAL_BUILDER,
      'declare const local: { readonly build: LocalBuilder };',
      'export const build = () => {',
      '  const op = local.build;',
      '  return op<{ errors: NotFound }>()(async () => panic(new NotFound({ id })));',
      '};',
    ),
  },
  {
    name: '[PDP-15][no-throw-in-op][DL-122] a panic in a body passed to the `op` of a parameter that hides the core namespace is accepted',
    code: lines(
      "import * as core from '@better-effect/core';",
      "import { panic } from '@better-effect/core';",
      "class NotFound extends core.NamedError('NotFound')<{ id: string }> {}",
      'declare const id: string;',
      LOCAL_BUILDER,
      'export const build = (core: { readonly op: LocalBuilder }) =>',
      '  core.op<{ errors: NotFound }>()(async () => panic(new NotFound({ id })));',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[PDP-06][no-throw-in-op][DL-122] a panic statement of a failure in the declared union is returned, and its comment stays',
    code: lines(
      ...PRELUDE,
      'export const find = op<{ errors: Gone | NotFound }>()(async ({ use }) => {',
      '  void use;',
      "  if (id === '') panic(new NotFound({ id }) /* gone */);",
      '  return id;',
      '});',
    ),
    errors: [
      panicked(
        8,
        18,
        lines(
          ...PRELUDE,
          'export const find = op<{ errors: Gone | NotFound }>()(async ({ use, fail }) => {',
          '  void use;',
          "  if (id === '') return fail(new NotFound({ id }) /* gone */);",
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[PDP-07][no-throw-in-op][DL-122] a returned panic in an op with no context parameter gains `fail`',
    code: lines(...PRELUDE, OPEN, '  return panic(new NotFound({ id }));', '});'),
    errors: [
      panicked(
        7,
        10,
        lines(...PRELUDE, OPEN_WITH_FAIL, '  return fail(new NotFound({ id }));', '});'),
      ),
    ],
    output: null,
  },
  {
    name: '[PDP-08][no-throw-in-op][DL-122] a panic as the expression body becomes `ctx.fail`',
    code: lines(
      ...PRELUDE,
      'export const find = op<{ errors: NotFound }>()(async (ctx) => panic(new NotFound({ id })));',
    ),
    errors: [
      panicked(
        6,
        63,
        lines(
          ...PRELUDE,
          'export const find = op<{ errors: NotFound }>()(async (ctx) => ctx.fail(new NotFound({ id })));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[PDP-09][no-throw-in-op][DL-122] a panic inside a conditional expression gets no suggestion',
    code: lines(
      ...PRELUDE,
      OPEN_WITH_FAIL,
      "  return id === '' ? panic(new NotFound({ id })) : id;",
      '});',
    ),
    errors: [panicked(7, 22)],
    output: null,
  },
  {
    name: '[PDP-10][no-throw-in-op][DL-122] a panic where a local `fail` hides the one of the op gets no suggestion',
    code: lines(
      ...PRELUDE,
      'declare const local: { fail(code: number): never };',
      OPEN,
      '  const fail = local.fail;',
      '  void fail;',
      '  panic(new NotFound({ id }));',
      '});',
      'export const hidden = op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  void fail;',
      '  {',
      '    const fail = local.fail;',
      '    panic(new NotFound({ id }));',
      '  }',
      '});',
    ),
    errors: [panicked(10, 3), panicked(16, 5)],
    output: null,
  },
  {
    name: '[PDP-11][no-throw-in-op][DL-122] a renamed panic from the kernel and an imported failure class are reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { panic as bug } from '@better-effect/kernel';",
      "import { NotFound } from './errors.ts';",
      'declare const id: string;',
      OPEN,
      '  bug(new NotFound({ id }));',
      '});',
    ),
    errors: [
      panicked(
        6,
        3,
        lines(
          "import { op } from '@better-effect/core';",
          "import { panic as bug } from '@better-effect/kernel';",
          "import { NotFound } from './errors.ts';",
          'declare const id: string;',
          OPEN_WITH_FAIL,
          '  return fail(new NotFound({ id }));',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[PDP-12][no-throw-in-op][DL-122] a panic reached through the core namespace is reported in a namespace op',
    code: lines(
      "import * as core from '@better-effect/core';",
      "class NotFound extends core.NamedError('NotFound')<{ id: string }> {}",
      'declare const id: string;',
      'export const find = core.op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  core.panic(new NotFound({ id }));',
      '});',
    ),
    errors: [
      panicked(
        5,
        3,
        lines(
          "import * as core from '@better-effect/core';",
          "class NotFound extends core.NamedError('NotFound')<{ id: string }> {}",
          'declare const id: string;',
          'export const find = core.op<{ errors: NotFound }>()(async ({ fail }) => {',
          '  return fail(new NotFound({ id }));',
          '});',
        ),
      ),
    ],
    output: null,
  },
];

runRuleCases('no-throw-in-op', rule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

it('[PDP-16][no-throw-in-op][DL-122] the goal and the description name a panic of a declared failure next to a throw', () => {
  expect({
    goal: rowOf('no-throw-in-op')?.goal,
    description: rule.meta?.docs?.description,
  }).toStrictEqual({
    goal: 'A throw in an op body is returned with fail, or ended with unreachable; a panic of a declared failure is returned with fail (G1, DL-122)',
    description:
      'Report a throw, or a panic of a declared failure, in an op body; return the failure with fail or call unreachable.',
  });
});

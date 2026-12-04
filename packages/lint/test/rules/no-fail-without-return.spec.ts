import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noFailWithoutReturnRule } from '../../src/rules/no-fail-without-return.ts';

// Fix cases carry the fixed text as `output` (the harness adds an idempotency case for each); a report inside a
// nested callback has no fix (`output: null`). Syntax-only rule: no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const notReturned = (line: number, column: number): ExpectedReport =>
  reportAt('failNotReturned', line, column);

const valid: ValidCase[] = [
  {
    name: '[no-fail-without-return] valid, an already returned `fail` and an arrow expression body',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const a = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
      'export const b = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound({ id })));',
    ),
  },
  {
    name: '[no-fail-without-return] valid, `fail` passed on or stored is not a dropped call',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  const f = fail;',
      '  const g = [id].map((x) => x).length > 0 ? f : fail;',
      '  void g;',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] valid, a `fail` that is not from the op context is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function fail(message: string): void;',
      'export const main = op()(async () => {',
      "  fail('x');",
      '  return 1;',
      '});',
      'export function plain(): void {',
      "  fail('y');",
      '}',
    ),
  },
  {
    name: '[no-fail-without-return] valid, a `fail` property of an unrelated object is not judged',
    code: lines(
      'const reporter = { fail(message: string): void { void message; } };',
      'export function check(): void {',
      "  reporter.fail('z');",
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-fail-without-return] `fail(e);` is fixed to `return fail(e);`',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] `ctx.fail(e);` through a context identifier is fixed the same way',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async (ctx) => {',
      "  if (id === '') {",
      '    ctx.fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async (ctx) => {',
      "  if (id === '') {",
      '    return ctx.fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] a renamed binding `({ fail: stop })` is recognised',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail: stop }) => {',
      "  if (id === '') {",
      '    stop(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail: stop }) => {',
      "  if (id === '') {",
      '    return stop(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] a braceless `if (bad) fail(e);` is fixed to `if (bad) return fail(e);`',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') fail(new NotFound({ id }));",
      '  return id;',
      '});',
    ),
    errors: [notReturned(4, 18)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') return fail(new NotFound({ id }));",
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] `else fail(e);` and a `switch` case are fixed',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id !== '') {",
      '    return id;',
      '  } else fail(new NotFound({ id }));',
      '  switch (id) {',
      "    case 'x': fail(new NotFound({ id }));",
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(6, 10), notReturned(8, 15)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id !== '') {",
      '    return id;',
      '  } else return fail(new NotFound({ id }));',
      '  switch (id) {',
      "    case 'x': return fail(new NotFound({ id }));",
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] `void fail(e);` is fixed by replacing `void ` with `return `',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    void fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-fail-without-return] a `fail(e);` statement inside a nested callback is reported without fix',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  [id].forEach(() => {',
      '    fail(new NotFound({ id }));',
      '  });',
      '  return id;',
      '});',
    ),
    errors: [notReturned(5, 5)],
    output: null,
  },
];

runRuleCases(
  'no-fail-without-return',
  noFailWithoutReturnRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

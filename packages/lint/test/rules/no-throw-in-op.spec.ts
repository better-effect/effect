import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { lines, rule, thrown } from '../support/no-throw-in-op.ts';
import { plugin } from '../../src/presets.ts';
import { rules } from '../../src/rules/index.ts';

const registered = rules['no-throw-in-op'];

const valid: ValidCase[] = [
  {
    name: '[no-throw-in-op] valid, the output of callUnreachable is accepted (idempotent)',
    code: lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  return unreachable('cannot happen');",
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, a throw inside a nested function of an op is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const check = op()(async () => {',
      '  const guard = (n: number): number => {',
      "    if (n < 0) throw new Error('negative');",
      '    return n;',
      '  };',
      '  return guard(1);',
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, a Tagged class thrown in a plain function is not judged',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export function guard(id: string): string {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '}',
    ),
  },
  {
    name: '[no-throw-in-op] valid, a rethrown caught value is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function risky(): Promise<number>;',
      'export const main = op()(async () => {',
      '  try {',
      '    return await risky();',
      '  } catch (e) {',
      '    throw e;',
      '  }',
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, a throw inside a nested callback or inside an `airlock` callback is not judged',
    code: lines(
      "import { Tagged, airlock, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const main = op()(async ({ use }) => {',
      '  [1].forEach(() => {',
      "    throw new NotFound({ id: 'a' });",
      '  });',
      '  return use(io(() => {',
      "    throw new NotFound({ id: 'b' });",
      '  }));',
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, the output of returnFail is accepted (idempotent)',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    return fail(new NotFound({ id }));',
      '  }',
      '  return id;',
      '});',
    ),
  },
  {
    name: '[no-throw-in-op] valid, the output of returnFail with ctx.fail is accepted (idempotent)',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
      "  return ctx.fail(new NotFound({ id: 'a' }));",
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-throw-in-op] throw of a same-file Tagged class inside an op body: report and suggestion',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [
      thrown(
        5,
        5,
        'NotFound',
        lines(
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => {',
          "  if (id === '') {",
          '    return fail(new NotFound({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] a class that extends a Tagged class of the same file is also judged',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'class Missing extends NotFound {}',
      'export const find = (id: string) => op<{ errors: Missing }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new Missing({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [
      thrown(
        6,
        5,
        'Missing',
        lines(
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'class Missing extends NotFound {}',
          'export const find = (id: string) => op<{ errors: Missing }>()(async ({ fail }) => {',
          "  if (id === '') {",
          '    return fail(new Missing({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] throw of a class from a module listed in `taggedModules` is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Gone } from './errors.ts';",
      'export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {',
      "  if (id === '') {",
      '    throw new Gone({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    options: [{ taggedModules: ['./errors.ts'] }],
    errors: [
      thrown(
        5,
        5,
        'Gone',
        lines(
          "import { op } from '@better-effect/core';",
          "import { Gone } from './errors.ts';",
          'export const find = (id: string) => op<{ errors: Gone }>()(async ({ fail }) => {',
          "  if (id === '') {",
          '    return fail(new Gone({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] a throw inside a `catch` block of the op body is judged',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'declare function risky(): Promise<number>;',
      'export const main = op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  try {',
      '    return await risky();',
      '  } catch {',
      "    throw new NotFound({ id: 'x' });",
      '  }',
      '});',
    ),
    errors: [
      thrown(
        8,
        5,
        'NotFound',
        lines(
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'declare function risky(): Promise<number>;',
          'export const main = op<{ errors: NotFound }>()(async ({ fail }) => {',
          '  try {',
          '    return await risky();',
          '  } catch {',
          "    return fail(new NotFound({ id: 'x' }));",
          '  }',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] the suggestion adds `fail` to the context destructuring when it is missing',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ use }) => {',
      "  if (id === '') {",
      '    throw new NotFound({ id });',
      '  }',
      '  return id;',
      '});',
    ),
    errors: [
      thrown(
        5,
        5,
        'NotFound',
        lines(
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'export const find = (id: string) => op<{ errors: NotFound }>()(async ({ use, fail }) => {',
          "  if (id === '') {",
          '    return fail(new NotFound({ id }));',
          '  }',
          '  return id;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] with no context parameter the suggestion introduces a destructured one',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const gone = op<{ errors: NotFound }>()(async () => {',
      "  throw new NotFound({ id: 'a' });",
      '});',
    ),
    errors: [
      thrown(
        4,
        3,
        'NotFound',
        lines(
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'export const gone = op<{ errors: NotFound }>()(async ({ fail }) => {',
          "  return fail(new NotFound({ id: 'a' }));",
          '});',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-throw-in-op] with a context identifier the suggestion writes `ctx.fail`',
    code: lines(
      "import { Tagged, op } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
      'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
      "  throw new NotFound({ id: 'a' });",
      '});',
    ),
    errors: [
      thrown(
        4,
        3,
        'NotFound',
        lines(
          "import { Tagged, op } from '@better-effect/core';",
          "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
          'export const gone = op<{ errors: NotFound }>()(async (ctx) => {',
          "  return ctx.fail(new NotFound({ id: 'a' }));",
          '});',
        ),
      ),
    ],
    output: null,
  },
];

describe('[no-throw-in-op] registry', () => {
  it('[no-throw-in-op] the rule is registered under its decided name', () => {
    expect(registered).toBeDefined();
  });

  it('[no-throw-in-op] the old name is not registered', () => {
    expect(plugin.rules['no-throw-failure']).toBeUndefined();
  });

  it('[no-throw-in-op] a config that names the old id finds no rule (exceptional)', () => {
    const config: Linter.Config[] = [
      {
        plugins: { '@better-effect': plugin as unknown as ESLint.Plugin },
        rules: { '@better-effect/no-throw-failure': 'error' },
      },
    ];
    expect(() => new Linter().verify('export const a = 1;', config)).toThrow(/no-throw-failure/);
  });
});

runRuleCases('no-throw-in-op', rule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

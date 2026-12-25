import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import {
  ADD_FAIL,
  CLASSES,
  WITH_FAIL,
  plain,
  rewrite,
  rule,
  throwingAfter,
  throwingOp,
  throwingOps,
  thrown,
} from '../support/no-throw-in-op.ts';
import type { Throwing } from '../support/no-throw-in-op.ts';

const kept = (head: string, failure?: string): Throwing =>
  rewrite(throwingOp(head, '()', failure), 'fail', ADD_FAIL);

const unchanged = (before: readonly string[]): Throwing => ({ before, after: before });

const losesFail = (name: string, ...body: readonly string[]): Throwing =>
  unchanged(throwingAfter(`op('${name}')`, '(ctx)', ...body));

const keepsFail = (name: string, ...body: readonly string[]): Throwing =>
  rewrite(throwingAfter(`op<{ errors: NotFound }>('${name}')`, '(ctx)', ...body), 'ctx.fail');

function shadowed(op: string, params: string, name: string, value: string): Throwing {
  return unchanged([
    `export const ${op} = op<{ errors: Gone }>('${op}')(async ${params} => {`,
    `  void ${name};`,
    '  {',
    `    const ${name} = ${value};`,
    '    throw new NotFound({ id });',
    '  }',
    '});',
  ]);
}

const WITH_LOCAL: readonly string[] = [
  ...CLASSES,
  'declare const local: { fail(code: number): never };',
];

const WITH_OTHER: readonly string[] = [...CLASSES, 'declare const other: never;'];

const keeping: InvalidCase[] = [
  {
    name: '[no-throw-in-op][DL-119][regression] a declared class is not declared twice',
    ...throwingOps(
      CLASSES,
      [
        kept("op<{ errors: Gone | NotFound }>('a')"),
        kept("op<{ errors: (Gone | NotFound) }>('b')"),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a named spec type and an intersection are not edited',
    ...throwingOps(
      [...CLASSES, 'type FindSpec = { errors: Gone };', 'type Extra = { deps: object };'],
      [kept("op<FindSpec>('a')"), kept("op<{ errors: Gone } & Extra>('b')")],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] an optional errors member and a computed key are not edited',
    ...throwingOps(
      CLASSES,
      [kept("op<{ errors?: Gone }>('c')"), kept("op<{ ['errors']: Gone }>('d')")],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] an index signature and a method signature are not edited',
    ...throwingOps(
      CLASSES,
      [kept("op<{ [key: string]: unknown }>('e')"), kept("op<{ errors(): Gone }>('f')")],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] an annotated context parameter keeps returnFail',
    ...throwingOps(
      [...CLASSES, "import type { OpContext } from '@better-effect/core';"],
      [
        rewrite(throwingOp("op<{ errors: Gone }>('k')", '(ctx: OpContext<Gone, {}>)'), 'ctx.fail'),
        rewrite(throwingOp("op<{ errors: Gone }>('m')", '({ fail }: OpContext<Gone, {}>)'), 'fail'),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a failure access shadowed at the throw gets no suggestion',
    ...throwingOps(
      WITH_LOCAL,
      [
        shadowed('n', '(ctx)', 'ctx', 'local'),
        shadowed('o', '({ fail })', 'fail', 'local.fail'),
        unchanged(throwingAfter("op('q')", '()', '  const fail = local.fail;')),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a generic class and a listed module class are not declared',
    ...throwingOps(
      [
        ...CLASSES,
        "import { Away } from './errors.ts';",
        "class Wrapped<T> extends NamedError('Wrapped')<{ value: T }> {}",
      ],
      [kept("op('w')", 'Wrapped({ value: id })'), kept("op('g')", 'Away({ id })')],
      thrown,
    ),
    options: [{ taggedModules: ['./errors.ts'] }],
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a class name bound nearer than the top-level class is not declared',
    ...throwingOps(
      CLASSES,
      [
        rewrite(
          [
            'export function make(NotFound: typeof Gone) {',
            "  return op('g')(async () => {",
            '    throw new NotFound({ id });',
            '  });',
            '}',
          ],
          'fail',
          ADD_FAIL,
        ),
        rewrite(
          throwingAfter(
            "op('h')",
            '()',
            "  class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          ),
          'fail',
          ADD_FAIL,
        ),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a class name bound as a type parameter is not declared',
    ...throwingOps(
      CLASSES,
      [
        rewrite(
          [
            'export function typed<NotFound>() {',
            "  return op('i')(async () => {",
            '    throw new NotFound({ id });',
            '  });',
            '}',
          ],
          'fail',
          ADD_FAIL,
        ),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a builder that is a parameter keeps returnFail',
    ...throwingOps(
      [...CLASSES, 'type LocalBuilder = (name: string) => (body: () => Promise<void>) => void;'],
      [
        rewrite(
          [
            'export function build(op: LocalBuilder) {',
            "  return op('j')(async () => {",
            '    throw new NotFound({ id });',
            '  });',
            '}',
          ],
          'fail',
          ADD_FAIL,
        ),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a new fail parameter that would capture an outer fail is not offered',
    ...throwingOps(
      WITH_FAIL,
      [
        unchanged(throwingAfter("op('x')", '()', '  void fail();')),
        unchanged(throwingAfter("op('y')", '({ deps })', '  void deps;', '  void fail();')),
        unchanged(throwingAfter("op('z')", '()', '  void [id].map(() => fail());')),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a new fail parameter that would capture a global fail is not offered',
    ...throwingOps(CLASSES, [unchanged(throwingAfter("op('v')", '()', '  void fail();'))], plain),
  },
  {
    name: '[no-throw-in-op][DL-119] fail is not taken out of a rest-bound context',
    ...throwingOps(
      CLASSES,
      [
        unchanged(throwingAfter("op('r')", '({ ...ctx })', '  void ctx;')),
        unchanged(throwingAfter("op('s')", '({ deps, ...rest })', '  void deps;', '  void rest;')),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a context binding that the body assigns gets no suggestion',
    ...throwingOps(
      WITH_OTHER,
      [
        unchanged(throwingAfter("op('a')", '({ fail })', '  fail = other;')),
        unchanged(throwingAfter("op<{ errors: NotFound }>('b')", '({ fail })', '  fail = other;')),
        unchanged(throwingAfter("op('c')", '(ctx)', '  ctx = other;')),
        unchanged(throwingAfter("op('d')", '({ fail })', '  void [id].map(() => (fail = other));')),
        unchanged(throwingAfter("op('e')", '({ fail })', '  var fail = other;')),
        unchanged(throwingAfter("op('f')", '({ fail: stop })', '  [stop] = other;')),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a context binding that a parameter default assigns gets no suggestion',
    ...throwingOps(
      WITH_OTHER,
      [
        unchanged(throwingAfter("op('i')", '({ fail }, _ = (fail = other))')),
        unchanged(throwingAfter("op<{ errors: NotFound }>('j')", '({ fail }, _ = (fail = other))')),
        unchanged(throwingAfter("op('k')", '(ctx, _ = (ctx = other))')),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][NTI-01] a body that assigns ctx.fail gets no suggestion',
    ...throwingOps(
      WITH_OTHER,
      [
        losesFail('a', '  ctx.fail = other;'),
        unchanged(throwingAfter("op<{ errors: NotFound }>('b')", '(ctx)', '  ctx.fail = other;')),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][NTI-02] every other direct write of ctx.fail gets no suggestion',
    ...throwingOps(
      WITH_OTHER,
      [
        losesFail('c', "  ctx['fail'] = other;"),
        losesFail('d', '  delete ctx.fail;'),
        losesFail('e', '  [ctx.fail] = other;'),
        losesFail('f', '  ({ fail: ctx.fail } = other);'),
        losesFail('g', '  (ctx as { fail: unknown }).fail = other;'),
        losesFail('h', '  void [id].map(() => (ctx.fail = other));'),
        unchanged(throwingAfter("op('i')", '(ctx, _ = (ctx.fail = other))')),
        losesFail('j', '  ctx[id] = other;'),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][NTI-03][regression] a body that leaves ctx.fail alone keeps returnFail',
    ...throwingOps(
      WITH_OTHER,
      [
        keepsFail('k', '  void ctx.now();'),
        keepsFail('l', "  if (id === '') ctx.fail(other);"),
        keepsFail('m', '  ctx.use = other;'),
        keepsFail('n', '  {', '    const ctx = { fail: other };', '    ctx.fail = other;', '  }'),
      ],
      thrown,
    ),
  },
];

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid: [], invalid: keeping },
  { hosts: ['eslint', 'oxlint'] },
);

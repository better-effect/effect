import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import {
  ADD_FAIL,
  CLASSES,
  WITH_FAIL,
  rewrite,
  rule,
  throwingAfter,
  throwingOp,
  throwingOps,
} from '../support/no-throw-in-op.ts';
import type { Swap, Throwing } from '../support/no-throw-in-op.ts';

function declared(line: number, column: number, name: string, output: string): ExpectedReport {
  return {
    messageId: 'throwInOp',
    data: { name },
    line,
    column,
    suggestions: [{ messageId: 'returnFailAndDeclare', output }],
  };
}

const addSpec = (name: string): Swap => [`op('${name}')`, `op<{ errors: NotFound }>('${name}')`];

const extended = (from: string, to: string): Throwing =>
  rewrite(throwingOp(from), 'fail', [from, to], ADD_FAIL);

const declaring: InvalidCase[] = [
  {
    name: '[no-throw-in-op][DL-119] an op without a spec gets one',
    ...throwingOps(
      CLASSES,
      [rewrite(throwingOp("op('find')"), 'fail', addSpec('find'), ADD_FAIL)],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a spec without an errors member gets one',
    ...throwingOps(
      [...CLASSES, 'interface Db { get(): string }'],
      [
        extended(
          "op<{ deps: { db: Db } }>('find')",
          "op<{ errors: NotFound; deps: { db: Db } }>('find')",
        ),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] the class joins a union, also behind an inferred context parameter',
    ...throwingOps(
      [...CLASSES, "class Lost extends NamedError('Lost')<{ id: string }> {}"],
      [
        extended(
          "op<{ errors: Gone | Lost }>('find')",
          "op<{ errors: Gone | Lost | NotFound }>('find')",
        ),
        rewrite(throwingOp("op<{ errors: Gone }>('l')", '(ctx)'), 'ctx.fail', [
          'errors: Gone',
          'errors: Gone | NotFound',
        ]),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a comment or a nested type argument is not a declaration',
    ...throwingOps(
      [...CLASSES, 'type Wrapper<T> = { inner: T };'],
      [
        extended(
          "op<{ errors: Gone /* NotFound */ }>('a')",
          "op<{ errors: Gone | NotFound /* NotFound */ }>('a')",
        ),
        extended(
          "op<{ errors: Wrapper<NotFound> }>('b')",
          "op<{ errors: Wrapper<NotFound> | NotFound }>('b')",
        ),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] a quoted errors key is extended',
    ...throwingOps(
      CLASSES,
      [extended("op<{ 'errors': Gone }>('find')", "op<{ 'errors': Gone | NotFound }>('find')")],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119] an outside fail that the body never reads does not block the declaration',
    ...throwingOps(
      [...WITH_FAIL, 'export const missing = fail();'],
      [
        rewrite(throwingOp("op('t')"), 'fail', addSpec('t'), ADD_FAIL),
        rewrite(
          throwingAfter(
            "op('u')",
            '()',
            '  const own = (fail: string): string => fail;',
            '  void own({ fail: id }.fail);',
          ),
          'fail',
          addSpec('u'),
          ADD_FAIL,
        ),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a context that names fail beside a rest binding keeps the combined suggestion',
    ...throwingOps(
      CLASSES,
      [
        rewrite(
          throwingAfter("op('t')", '({ fail, ...rest })', '  void rest;'),
          'fail',
          addSpec('t'),
        ),
      ],
      declared,
    ),
  },
  {
    name: '[no-throw-in-op][DL-119][regression] a fail bound or assigned beside the throw does not withhold the suggestion',
    ...throwingOps(
      WITH_FAIL,
      [
        rewrite(
          throwingAfter("op('u')", '()', '  {', '    const fail = id;', '    void fail;', '  }'),
          'fail',
          addSpec('u'),
          ADD_FAIL,
        ),
        rewrite(throwingAfter("op('w')", '(ctx)', '  void fail();'), 'ctx.fail', addSpec('w')),
        rewrite(
          throwingAfter(
            "op('g')",
            '({ fail })',
            '  {',
            '    let fail = id;',
            "    fail = '';",
            '    void fail;',
            '  }',
          ),
          'fail',
          addSpec('g'),
        ),
        rewrite(throwingAfter("op('h')", '({ fail = id })'), 'fail', addSpec('h')),
      ],
      declared,
    ),
  },
];

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid: [], invalid: declaring },
  { hosts: ['eslint', 'oxlint'] },
);

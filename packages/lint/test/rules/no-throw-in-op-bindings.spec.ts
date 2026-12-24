import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import {
  ADD_FAIL,
  CLASSES,
  plain,
  rewrite,
  rule,
  throwingAfter,
  throwingOps,
  thrown,
} from '../support/no-throw-in-op.ts';
import type { Throwing } from '../support/no-throw-in-op.ts';

const SPEC = 'op<{ errors: NotFound }>';

const JS_CLASSES: readonly string[] = [
  "import { NamedError, op } from '@better-effect/core';",
  "class NotFound extends NamedError('NotFound') {}",
  "const id = 'a';",
];

const unchanged = (before: readonly string[]): Throwing => ({ before, after: before });

const withThis = (name: string, params: string): Throwing =>
  unchanged([
    `export const ${name} = op('${name}')(async function execute(${params}) {`,
    '  throw new NotFound({ id });',
    '});',
  ]);

const inBlock = (name: string): readonly string[] => [
  '  {',
  `    function ${name}() {}`,
  `    ${name}();`,
  '  }',
];

const inFunction = (name: string): readonly string[] => [
  '  const own = () => {',
  `    function ${name}() {}`,
  `    ${name}();`,
  '  };',
  '  void own;',
];

const bindings: InvalidCase[] = [
  {
    name: '[no-throw-in-op][NTB-01][regression] a context binding that a function declaration redeclares gets no suggestion @DL-119',
    ...throwingOps(
      JS_CLASSES,
      [
        unchanged(throwingAfter("op('a')", '(ctx)', '  function ctx() {}')),
        unchanged(throwingAfter("op('b')", '({ fail })', '  function fail() {}')),
        unchanged(throwingAfter("op('c')", '({ fail: stop })', '  function stop() {}')),
      ],
      plain,
    ),
    filename: 'src/declared.js',
  },
  {
    name: '[no-throw-in-op][NTB-02][regression] a body with a this parameter gets no suggestion @DL-119',
    ...throwingOps(
      CLASSES,
      [
        withThis('d', 'this: void'),
        withThis('e', 'this: void, ctx'),
        withThis('f', 'this: void, { fail }'),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][NTB-03][regression] a function of the same name in a nested block or function keeps returnFail @DL-119',
    ...throwingOps(
      CLASSES,
      [
        rewrite(throwingAfter(`${SPEC}('g')`, '(ctx)', ...inBlock('ctx')), 'ctx.fail'),
        rewrite(throwingAfter(`${SPEC}('h')`, '({ fail })', ...inBlock('fail')), 'fail'),
        rewrite(throwingAfter(`${SPEC}('i')`, '({ fail: stop })', ...inBlock('stop')), 'stop'),
        rewrite(throwingAfter(`${SPEC}('j')`, '(ctx)', ...inFunction('ctx')), 'ctx.fail'),
        rewrite(throwingAfter(`${SPEC}('k')`, '({ fail })', ...inFunction('fail')), 'fail'),
        rewrite(throwingAfter(`${SPEC}('m')`, '({ fail: stop })', ...inFunction('stop')), 'stop'),
      ],
      thrown,
    ),
  },
  {
    name: '[no-throw-in-op][NTB-04][regression] a use strict body with no parameter gets no suggestion @DL-119',
    ...throwingOps(
      CLASSES,
      [
        unchanged(throwingAfter("op('n')", '()', "  'use strict';")),
        unchanged(throwingAfter(`${SPEC}('o')`, '()', "  'use strict';")),
      ],
      plain,
    ),
  },
  {
    name: '[no-throw-in-op][NTB-05][regression] another directive or a late use strict keeps returnFail @DL-119',
    ...throwingOps(
      CLASSES,
      [
        rewrite(throwingAfter(`${SPEC}('p')`, '()', "  'use client';"), 'fail', ADD_FAIL),
        rewrite(
          throwingAfter(`${SPEC}('q')`, '()', '  void id;', "  'use strict';"),
          'fail',
          ADD_FAIL,
        ),
      ],
      thrown,
    ),
  },
];

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid: [], invalid: bindings },
  { hosts: ['eslint', 'oxlint'] },
);

import { noResultInFactoryRule } from '../../src/rules/no-result-in-factory.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const NAME = 'no-result-in-factory';

const HEAD: readonly string[] = [
  "import { wire } from '@better-effect/wire';",
  "import { err, ok } from '@better-effect/core';",
  'declare const ping: unknown;',
];

const unreported = (title: string, ...body: readonly string[]): ValidCase => ({
  name: title,
  filename: 'src/deps.ts',
  code: [...HEAD, ...body].join('\n'),
});

const reported = (
  title: string,
  body: readonly string[],
  errors: InvalidCase['errors'],
): InvalidCase => ({ ...unreported(title, ...body), errors, output: null });

const hit = (line: number, column: number) => reportAt('resultInFactory', line, column);

const valid: readonly ValidCase[] = [
  unreported(
    '[RF-01] a generator method that completes with a Result is not reported',
    'wire({ *items() { yield 1; return ok(ping); } });',
  ),
  unreported(
    '[RF-01] an async generator method that completes with a Result is not reported',
    'wire({ async *items() { yield 1; return err(ping); } });',
  ),
  unreported(
    '[RF-01] a generator function expression that completes with a Result is not reported',
    'wire({ items: function* () { yield 1; return ok(ping); } });',
  ),
  unreported(
    '[RF-02] an accessor that returns a Result is not reported',
    'wire({ get value() { return ok(ping); } });',
  ),
  unreported(
    '[RF-02] a plain prototype initializer that returns a Result is not reported',
    'wire({ __proto__: () => ok(1) });',
  ),
  unreported(
    '[RF-03] a Result factory that a later own static property replaces is not reported',
    "wire({ ['value']: () => ok(ping), value: () => 42 });",
  ),
  unreported(
    '[RF-03] a Result factory that a later literal spread replaces is not reported',
    'wire({ value: () => ok(ping), ...{ value: () => 42 } });',
  ),
  unreported(
    '[RF-04] a Result factory under a computed key that is no literal is not reported',
    'declare const key: string;',
    'wire({ [key]: () => ok(ping) });',
  ),
  unreported(
    '[RF-07] [regression] a Result factory that only a literal spread introduces is not reported',
    'wire({ ...{ value: () => ok(ping) } });',
  ),
];

const invalid: readonly InvalidCase[] = [
  reported(
    '[RF-05] [regression] arrow, async and method factories that return a Result are reported',
    [
      'wire({',
      '  a: () => ok(ping),',
      '  b: async () => err(ping),',
      '  c() {',
      '    return ok(ping);',
      '  },',
      '});',
    ],
    [hit(5, 12), hit(6, 18), hit(8, 12)],
  ),
  reported(
    '[RF-06] [regression] a later method under a literal computed key that supplies the factory is reported',
    ['wire({', '  value: () => 42,', "  ['value']() {", '    return ok(ping);', '  },', '});'],
    [hit(7, 12)],
  ),
  reported(
    '[RF-06] [regression] a factory under a computed literal prototype key is reported',
    ["wire({ ['__proto__']: () => ok(ping) });"],
    [hit(4, 29)],
  ),
  reported(
    '[RF-07] [regression] a written factory beside a literal spread of another key is reported',
    ['wire({ value: () => ok(ping), ...{ other: () => 42 } });'],
    [hit(4, 21)],
  ),
  reported(
    '[RF-07] [regression] a written factory that replaces a literal spread entry is reported',
    ['wire({ ...{ value: () => 42 }, value: () => ok(ping) });'],
    [hit(4, 45)],
  ),
];

runRuleCases(NAME, noResultInFactoryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noTracedSingleOpRule } from '../../src/rules/no-traced-single-op.ts';

const NAME = 'no-traced-single-op';
const SAMPLE_FILE = 'src/checkout.ts';
const HELPER = "import { withSpan } from '@better-effect/opentelemetry';";
const CORE = "import { all, op, scope, timeout } from '@better-effect/core';";
const CHARGE = "const charge = op('charge')(async () => 1);";
const NAMESPACES = [
  "import * as otel from '@better-effect/opentelemetry';",
  "import * as core from '@better-effect/core';",
];

const source = (...rows: string[]): string => rows.join('\n');

function accepted(title: string, code: string): ValidCase {
  return { name: title, code, filename: SAMPLE_FILE };
}

function reported(title: string, code: string, anchor: string, output: string | null): InvalidCase {
  const offset = code.indexOf(anchor);
  if (offset < 0) panic(new Error(`anchor "${anchor}" is not in the code of ${title}`));
  const before = code.slice(0, offset).split('\n');
  return {
    name: title,
    code,
    filename: SAMPLE_FILE,
    errors: [reportAt('tracedSingleOp', before.length, (before.at(-1) ?? '').length + 1)],
    output,
  };
}

const valid: ValidCase[] = [
  accepted(
    '[TS-01] a group of ops is not reported',
    source(HELPER, CORE, CHARGE, "export const work = withSpan('pair', all([charge, charge]));"),
  ),
  accepted(
    '[TS-02] a scope is not reported',
    source(
      HELPER,
      CORE,
      CHARGE,
      "export const work = withSpan('inside', scope(async (open) => open(charge)));",
    ),
  ),
  accepted(
    '[TS-03] a wrapper around an op is not reported',
    source(HELPER, CORE, CHARGE, "export const work = withSpan('slow', timeout(charge, 1000));"),
  ),
  accepted(
    '[TS-04] a call with options is not reported',
    source(
      HELPER,
      CORE,
      CHARGE,
      "export const work = withSpan('charge', charge, { attributes: { kind: 'card' } });",
    ),
  ),
  accepted(
    '[TS-05] an op that is imported is not reported',
    source(
      HELPER,
      "import { charge } from './charge.ts';",
      "export const work = withSpan('charge', charge);",
    ),
  ),
  accepted(
    '[TS-06] an op held in a let is not reported',
    source(
      HELPER,
      CORE,
      "let charge = op('charge')(async () => 1);",
      "export const work = withSpan('charge', charge);",
    ),
  ),
  accepted(
    '[TS-07] a call of a factory in the same file is not reported',
    source(
      HELPER,
      CORE,
      "const getUser = (id: number) => op('getUser')(async () => id);",
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-08] an op built without a name is not reported',
    source(HELPER, CORE, "export const work = withSpan('charge', op()(async () => 1));"),
  ),
  accepted(
    '[TS-09] the helper of another package is not reported',
    source(
      "import { withSpan } from '@better-effect/otel';",
      CORE,
      CHARGE,
      "export const work = withSpan('charge', charge);",
    ),
  ),
  accepted(
    '[TS-10] a local function with the name of the helper is not reported',
    source(
      CORE,
      CHARGE,
      'const withSpan = <T>(name: string, value: T): T => value;',
      "export const work = withSpan('charge', charge);",
    ),
  ),
  accepted(
    '[TS-11] a parameter that shadows the import is not reported',
    source(
      HELPER,
      CORE,
      CHARGE,
      "export const work = (withSpan: (name: string, value: unknown) => unknown) => withSpan('charge', charge);",
    ),
  ),
  accepted(
    '[TS-12] an op function that is not the one of core is not reported',
    source(
      HELPER,
      'const op = (name: string) => (body: () => unknown) => ({ name, body });',
      "const charge = op('charge')(async () => 1);",
      "export const work = withSpan('charge', charge);",
    ),
  ),
  accepted(
    '[TS-13] a call with only a name is not reported',
    source(HELPER, "export const work = withSpan('charge');"),
  ),
];

const invalid: InvalidCase[] = [
  reported(
    '[TS-14] a span around one inline named op is reported and unwrapped',
    source(HELPER, CORE, "export const work = withSpan('charge', op('charge')(async () => 1));"),
    "withSpan('charge'",
    source(HELPER, CORE, "export const work = op('charge')(async () => 1);"),
  ),
  reported(
    '[TS-15] a span around a named op whose body runs two ops is reported and unwrapped',
    source(
      HELPER,
      CORE,
      'declare const first: () => Promise<void>;',
      'declare const second: () => Promise<void>;',
      "export const work = withSpan('charge', op('charge')(async () => { await first(); await second(); }));",
    ),
    "withSpan('charge'",
    source(
      HELPER,
      CORE,
      'declare const first: () => Promise<void>;',
      'declare const second: () => Promise<void>;',
      "export const work = op('charge')(async () => { await first(); await second(); });",
    ),
  ),
  reported(
    '[TS-16] a span around a module-level const op is reported and unwrapped',
    source(HELPER, CORE, CHARGE, "export const work = withSpan('charge', charge);"),
    "withSpan('charge'",
    source(HELPER, CORE, CHARGE, 'export const work = charge;'),
  ),
  reported(
    '[TS-17] a span around a const op of the enclosing function is reported and unwrapped',
    source(
      HELPER,
      CORE,
      'export function run() {',
      "  const charge = op('charge')(async () => 1);",
      "  return withSpan('charge', charge);",
      '}',
    ),
    "withSpan('charge'",
    source(
      HELPER,
      CORE,
      'export function run() {',
      "  const charge = op('charge')(async () => 1);",
      '  return charge;',
      '}',
    ),
  ),
  reported(
    '[TS-18] a renamed import of the helper is reported and unwrapped',
    source(
      "import { withSpan as span } from '@better-effect/opentelemetry';",
      CORE,
      "export const work = span('charge', op('charge')(async () => 1));",
    ),
    "span('charge'",
    source(
      "import { withSpan as span } from '@better-effect/opentelemetry';",
      CORE,
      "export const work = op('charge')(async () => 1);",
    ),
  ),
  reported(
    '[TS-19] namespace imports of both packages are reported and unwrapped',
    source(
      ...NAMESPACES,
      "export const work = otel.withSpan('charge', core.op('charge')(async () => 1));",
    ),
    "otel.withSpan('charge'",
    source(...NAMESPACES, "export const work = core.op('charge')(async () => 1);"),
  ),
  reported(
    '[TS-20] an op built with a type argument is reported and unwrapped',
    source(
      HELPER,
      CORE,
      'interface Spec {',
      '  readonly id: string;',
      '}',
      "export const work = withSpan('charge', op<Spec>('charge')(async () => 1));",
    ),
    "withSpan('charge'",
    source(
      HELPER,
      CORE,
      'interface Spec {',
      '  readonly id: string;',
      '}',
      "export const work = op<Spec>('charge')(async () => 1);",
    ),
  ),
  reported(
    '[TS-21] the fix keeps a space where the call touches a word before it',
    source(
      NAMESPACES[0] ?? '',
      CORE,
      CHARGE,
      "export function work() { return(otel.withSpan)('charge', charge); }",
    ),
    "(otel.withSpan)('charge'",
    source(NAMESPACES[0] ?? '', CORE, CHARGE, 'export function work() { return charge; }'),
  ),
  reported(
    '[TS-22] a span name built by a call is reported without a fix',
    source(
      HELPER,
      CORE,
      CHARGE,
      'declare const chooseName: () => string;',
      'export const work = withSpan(chooseName(), charge);',
    ),
    'withSpan(chooseName()',
    null,
  ),
  reported(
    '[TS-23] the fix keeps a space where the call touches a word after it',
    source(
      HELPER,
      CORE,
      CHARGE,
      "export const isOp = withSpan('charge', charge)instanceof Object;",
    ),
    "withSpan('charge'",
    source(HELPER, CORE, CHARGE, 'export const isOp = charge instanceof Object;'),
  ),
  reported(
    '[TS-24] a template name with an identifier in it is reported and unwrapped',
    source(
      HELPER,
      CORE,
      CHARGE,
      "const kind = 'card';",
      'export const work = withSpan(`charge-$' + '{kind}`, charge);',
    ),
    'withSpan(`charge-',
    source(HELPER, CORE, CHARGE, "const kind = 'card';", 'export const work = charge;'),
  ),
];

runRuleCases(NAME, noTracedSingleOpRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { noTracedSingleOpRule } from '../../src/rules/no-traced-single-op.ts';
import {
  CHARGE,
  CORE,
  GET_USER,
  HELPER,
  NAMESPACES,
  PAY,
  PICK,
  reported,
  source,
  suggested,
  valid,
} from '../support/traced-single-op-inputs.ts';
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
  suggested(
    '[TS-07] a call of a factory in the same file is reported with a suggestion and no fix',
    source(HELPER, CORE, GET_USER, "export const work = withSpan('user', getUser(1));"),
    "withSpan('user'",
    source(HELPER, CORE, GET_USER, 'export const work = getUser(1);'),
  ),
  suggested(
    '[TS-35] a function declaration whose paths each return one named op gets the suggestion',
    source(HELPER, CORE, CHARGE, ...PAY, "export const work = withSpan('payment', pay(1));"),
    "withSpan('payment'",
    source(HELPER, CORE, CHARGE, ...PAY, 'export const work = pay(1);'),
  ),
  suggested(
    '[TS-36] a factory that picks one of two named ops gets the suggestion',
    source(HELPER, CORE, PICK, "export const work = withSpan('payment', pick(true));"),
    "withSpan('payment'",
    source(HELPER, CORE, PICK, 'export const work = pick(true);'),
  ),
  reported(
    '[TS-37] a factory call with a span name built by a call is reported without a suggestion',
    source(
      HELPER,
      CORE,
      GET_USER,
      'declare const chooseName: () => string;',
      'export const work = withSpan(chooseName(), getUser(1));',
    ),
    'withSpan(chooseName()',
    null,
  ),
];

runRuleCases(
  'no-traced-single-op',
  noTracedSingleOpRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

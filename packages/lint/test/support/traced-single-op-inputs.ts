import type { ValidCase } from '../harness.ts';

export const SAMPLE_FILE = 'src/checkout.ts';
export const HELPER = "import { withSpan } from '@better-effect/opentelemetry';";
export const CORE = "import { all, op, scope, timeout } from '@better-effect/core';";
export const CHARGE = "const charge = op('charge')(async () => 1);";
export const source = (...rows: string[]): string => rows.join('\n');

export function accepted(title: string, code: string): ValidCase {
  return { name: title, code, filename: SAMPLE_FILE };
}

export const valid: ValidCase[] = [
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

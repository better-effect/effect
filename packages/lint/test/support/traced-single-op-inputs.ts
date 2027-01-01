import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from './cases.ts';
import { panic } from '@better-effect/kernel';
import type { ExpectedReport } from './cases.ts';

export const SAMPLE_FILE = 'src/checkout.ts';
export const HELPER = "import { withSpan } from '@better-effect/opentelemetry';";
export const CORE = "import { all, op, scope, timeout } from '@better-effect/core';";
export const CHARGE = "const charge = op('charge')(async () => 1);";
export const GET_USER = "const getUser = (id: number) => op('getUser')(async () => id);";
export const PICK =
  "const pick = (card: boolean) => (card ? op('card')(async () => 1) : op('cash')(async () => 2));";
export const PAY = [
  'function pay(id: number) {',
  "  if (id < 0) throw new Error('no such payment');",
  '  if (id === 0) {',
  '    return charge;',
  '  } else {',
  "    return op('pay')(async () => { return id; });",
  '  }',
  '}',
];
export const NAMESPACES = [
  "import * as otel from '@better-effect/opentelemetry';",
  "import * as core from '@better-effect/core';",
];

export const source = (...rows: string[]): string => rows.join('\n');

export function accepted(title: string, code: string): ValidCase {
  return { name: title, code, filename: SAMPLE_FILE };
}

export function reported(
  title: string,
  code: string,
  anchor: string,
  output: string | null,
): InvalidCase {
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

export function suggested(
  title: string,
  code: string,
  anchor: string,
  output: string,
): InvalidCase {
  const base = reported(title, code, anchor, null);
  const withSuggestion = (error: ExpectedReport): ExpectedReport => ({
    ...error,
    suggestions: [{ messageId: 'tracedSingleOp', output }],
  });
  return { ...base, errors: base.errors.map(withSuggestion) };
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
  accepted(
    '[TS-26] [regression] a factory that can return a group is not reported',
    source(
      HELPER,
      CORE,
      CHARGE,
      'function getUser(id: number) {',
      '  if (id < 0) return all([charge, charge]);',
      "  return op('getUser')(async () => id);",
      '}',
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-27] [regression] a factory with a path that returns a plain value is not reported',
    source(
      HELPER,
      CORE,
      'function getUser(id: number) {',
      '  if (id < 0) return null;',
      "  return op('getUser')(async () => id);",
      '}',
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-28] [regression] a factory with a return that has no value is not reported',
    source(
      HELPER,
      CORE,
      'function getUser(id: number) {',
      '  if (id < 0) return;',
      "  return op('getUser')(async () => id);",
      '}',
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-29] [regression] a factory that can end without a return is not reported',
    source(
      HELPER,
      CORE,
      'function getUser(id: number) {',
      "  if (id > 0) return op('getUser')(async () => id);",
      '}',
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-30] [regression] a call of an imported factory is not reported',
    source(
      HELPER,
      "import { getUser } from './user.ts';",
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-31] [regression] a factory call with span options is not reported',
    source(
      HELPER,
      CORE,
      GET_USER,
      "export const work = withSpan('user', getUser(1), { attributes: { kind: 'admin' } });",
    ),
  ),
  accepted(
    '[TS-32] [regression] a call of an async function is not reported',
    source(
      HELPER,
      CORE,
      "const getUser = async (id: number) => op('getUser')(async () => id);",
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-33] [regression] a call of a factory held in a let is not reported',
    source(
      HELPER,
      CORE,
      "let getUser = (id: number) => op('getUser')(async () => id);",
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-34] [regression] a call of a factory that is an object member is not reported',
    source(
      HELPER,
      CORE,
      "const users = { getUser: (id: number) => op('getUser')(async () => id) };",
      "export const work = withSpan('user', users.getUser(1));",
    ),
  ),
  accepted(
    '[TS-38] [regression] a call of a generator function is not reported',
    source(
      HELPER,
      CORE,
      "function* getUser(id: number) { return op('getUser')(async () => id); }",
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-39] [regression] a factory that returns a parameter with the name of a const op is not reported',
    source(
      HELPER,
      CORE,
      CHARGE,
      'const getUser = (charge: number) => charge;',
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-40] [regression] a factory that ends with a try is not reported',
    source(
      HELPER,
      CORE,
      CHARGE,
      'function getUser(id: number) {',
      '  try {',
      "    return op('getUser')(async () => id);",
      '  } catch {',
      '    return charge;',
      '  }',
      '}',
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
  accepted(
    '[TS-41] [regression] a factory that ends with a loop is not reported',
    source(
      HELPER,
      CORE,
      'function getUser(id: number) {',
      '  while (true) {',
      "    return op('getUser')(async () => id);",
      '  }',
      '}',
      "export const work = withSpan('user', getUser(1));",
    ),
  ),
];

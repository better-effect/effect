import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { duplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';
import { noInstanceofFailureRule } from '../../src/rules/no-instanceof-failure.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { NamedError } from '@better-effect/core';";
const FILE = 'src/sample.ts';

const shadowedBase: ValidCase = {
  name: '[probe-2] a parameter base of a local class is silent',
  code: lines(
    IMPORT,
    "const Base = NamedError('Failure');",
    'class Failure extends Base<{}> {}',
    'export function check(Base: new () => object, e: unknown) {',
    '  class Failure extends Base {}',
    '  return e instanceof Failure;',
    '}',
  ),
  filename: FILE,
};

const shadowedObject: ValidCase = {
  name: '[probe-3] a local Object.freeze is not unwrapped',
  code: lines(
    IMPORT,
    'const Object = { freeze: (_: unknown) => class Plain {} };',
    "const Base = Object.freeze(NamedError('TypeError'));",
    'class Local extends Base {}',
    'export const check = (e: Local): boolean => e instanceof Local;',
  ),
  filename: FILE,
};

const outerCheck: InvalidCase = {
  name: '[probe-1] the outer class keeps its own base',
  code: lines(
    IMPORT,
    "export const Base = NamedError('Outer');",
    'class Failure extends Base<{}> {}',
    'export const check = (e: Failure): boolean => e instanceof Failure;',
    'export function make() {',
    "  const OtherBase = NamedError('Inner');",
    '  class Failure extends OtherBase<{}> {}',
    '  return Failure;',
    '}',
  ),
  filename: FILE,
  errors: [reportAt('instanceofFailure', 4, 47, { name: 'Failure' })],
  output: null,
};

const hosts = { hosts: ['eslint', 'oxlint'] } as const;

runRuleCases(
  'probe instanceof',
  noInstanceofFailureRule,
  { valid: [shadowedBase, shadowedObject], invalid: [outerCheck] },
  hosts,
);
runRuleCases(
  'probe duplicate',
  duplicateErrorNameRule,
  { valid: [shadowedObject], invalid: [] },
  hosts,
);

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { noInstanceofFailureRule } from '../../src/rules/no-instanceof-failure.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { NamedError } from '@better-effect/core';";
const GONE_BASE = "const Base = NamedError('Gone');";
const GONE = 'class Gone extends Base<{}> {}';
const OTHER = "class Other extends NamedError('Other')<{}> {}";
const CHECK = 'export const check = (e: unknown): boolean => e instanceof ApiDown;';
const FILE = 'src/sample.ts';
const listed = [{ failureClasses: ['ApiDown'] }];

const reported = (name: string, ...rows: string[]): InvalidCase => ({
  name,
  code: lines(...rows),
  filename: FILE,
  errors: [{ messageId: 'instanceofFailure' }],
  output: null,
});

const listedCase = (name: string, ...rows: string[]): InvalidCase => ({
  ...reported(name, ...rows, CHECK),
  options: listed,
});

const valid: ValidCase[] = [
  {
    name: 'round 1: a parameter supplies the base of the local class',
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
  },
];

const invalid: InvalidCase[] = [
  listedCase('listed: imported', "import { ApiDown } from './errors.ts';"),
  listedCase('listed: declared', 'class ApiDown extends Error {}'),
  listedCase(
    'listed: imported base',
    "import { RemoteBase } from './errors.ts';",
    'class ApiDown extends RemoteBase {}',
  ),
  listedCase('listed: declare class', 'declare class ApiDown extends Error {}'),
  listedCase('listed: const', 'declare const lib: any;', 'const ApiDown = lib.ApiDown;'),
  listedCase('listed: destructured', 'declare const lib: any;', 'const { ApiDown } = lib;'),
  {
    ...reported(
      'listed: subclass',
      'class ApiDown extends Error {}',
      'class Sub extends ApiDown {}',
      'export const check = (e: unknown): boolean => e instanceof Sub;',
    ),
    options: listed,
  },
  reported(
    'optional parameter',
    IMPORT,
    GONE_BASE,
    GONE,
    'export function check(e?: Gone) { return e instanceof Gone; }',
  ),
  reported(
    'optional parameter, negated',
    IMPORT,
    GONE_BASE,
    GONE,
    'export const check = (e?: Gone): boolean => !(e instanceof Gone);',
  ),
  reported(
    'optional parameter, union',
    IMPORT,
    GONE_BASE,
    GONE,
    OTHER,
    'export function check(e?: Gone | Other) { return e instanceof Gone; }',
  ),
  reported(
    'optional parameter property',
    IMPORT,
    GONE_BASE,
    GONE,
    'export class Holder {',
    '  constructor(readonly e?: Gone) { void (e instanceof Gone); }',
    '}',
  ),
  {
    name: 'required parameter keeps the fix behind an inner type alias',
    code: lines(
      IMPORT,
      GONE_BASE,
      GONE,
      'export function check(e: Gone) { { type e = string; return e instanceof Gone; } }',
    ),
    filename: FILE,
    errors: [{ messageId: 'instanceofFailure' }],
    output: lines(
      IMPORT,
      GONE_BASE,
      GONE,
      "export function check(e: Gone) { { type e = string; return e.name === 'Gone'; } }",
    ),
  },
  reported(
    'round 1: an inner namesake leaves the exported base without a fix',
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
];

runRuleCases(
  'round 3 probe',
  noInstanceofFailureRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

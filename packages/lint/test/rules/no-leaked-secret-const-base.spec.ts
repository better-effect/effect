import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noLeakedSecretRule } from '../../src/rules/no-leaked-secret.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const CORE = "import { NamedError } from '@better-effect/core';";
const CONFIG = "import { reveal, type Redacted } from '@better-effect/config';";
const AUTH_BASE = "const AuthFailedBase = NamedError('AuthFailed');";
const AUTH_FAILED = 'class AuthFailed extends AuthFailedBase<{ key: string }> {}';
const DENIED =
  'export const denied = (key: Redacted<string>): AuthFailed => new AuthFailed({ key: reveal(key) });';

const valid: ValidCase[] = [
  {
    name: '[LSB-05] [regression] a class on a let base is not a sink',
    code: lines(
      CORE,
      CONFIG,
      "let AuthFailedBase = NamedError('AuthFailed');",
      AUTH_FAILED,
      DENIED,
    ),
  },
  {
    name: '[LSB-06] [regression] a class on a const base made by another function is not a sink',
    code: lines(
      CORE,
      CONFIG,
      "const AuthFailedBase = makeCredentials('AuthFailed');",
      AUTH_FAILED,
      DENIED,
    ),
  },
  {
    name: '[LSB-07] [regression] a parameter that shadows the const base is not read',
    code: lines(
      CORE,
      CONFIG,
      AUTH_BASE,
      'export function make(AuthFailedBase: new (fields: object) => object, key: Redacted<string>) {',
      '  class AuthFailed extends AuthFailedBase {}',
      '  return new AuthFailed({ key: reveal(key) });',
      '}',
    ),
  },
  {
    name: '[LSB-08] [regression] a const base from a parameter that shadows the import is not read',
    code: lines(
      CORE,
      CONFIG,
      'export function make(NamedError: (tag: string) => new (fields: object) => object, key: Redacted<string>) {',
      "  const AuthFailedBase = NamedError('AuthFailed');",
      '  class AuthFailed extends AuthFailedBase {}',
      '  return new AuthFailed({ key: reveal(key) });',
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[LSB-01] a secret in the constructor of a class on a const base is reported',
    code: lines(CORE, CONFIG, AUTH_BASE, AUTH_FAILED, DENIED),
    errors: [reportAt('leakedSecret', 5, 84)],
    output: null,
  },
  {
    name: '[LSB-02] a frozen const base is read',
    code: lines(
      CORE,
      CONFIG,
      "const AuthFailedBase = Object.freeze(NamedError('AuthFailed'));",
      AUTH_FAILED,
      DENIED,
    ),
    errors: [reportAt('leakedSecret', 5, 84)],
    output: null,
  },
  {
    name: '[LSB-03] a const base from a namespace import is read',
    code: lines(
      "import * as core from '@better-effect/core';",
      CONFIG,
      "const AuthFailedBase = core.NamedError('AuthFailed');",
      AUTH_FAILED,
      DENIED,
    ),
    errors: [reportAt('leakedSecret', 5, 84)],
    output: null,
  },
  {
    name: '[LSB-04] an exported const base with a type annotation is read',
    code: lines(
      "import { NamedError, type NamedErrorConstructor } from '@better-effect/core';",
      CONFIG,
      "export const AuthFailedBase: NamedErrorConstructor<'AuthFailed'> = NamedError('AuthFailed');",
      AUTH_FAILED,
      DENIED,
    ),
    errors: [reportAt('leakedSecret', 5, 84)],
    output: null,
  },
  {
    name: '[LSB-09] a const base from a renamed import is read',
    code: lines(
      "import { NamedError as Named } from '@better-effect/core';",
      CONFIG,
      "const AuthFailedBase = Named('AuthFailed');",
      AUTH_FAILED,
      DENIED,
    ),
    errors: [reportAt('leakedSecret', 5, 84)],
    output: null,
  },
];

runRuleCases(
  'no-leaked-secret (const base)',
  noLeakedSecretRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

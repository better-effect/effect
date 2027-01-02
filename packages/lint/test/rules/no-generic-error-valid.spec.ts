import { KERNEL_SCOPE_FILE } from '../support/generic-error-sources.ts';
import { runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
import {
  accepted,
  lines,
  FAILED_CLASS,
  KERNEL_OPTIONS,
  DEC,
  PLAIN_THROW,
} from '../support/generic-error-sources.ts';
import { noGenericErrorRule } from '../../src/rules/no-generic-error.ts';

const valid: readonly ValidCase[] = [
  accepted(
    '[regression] valid, a NamedError base with typed fields is not a platform error class',
    lines(
      "import { NamedError } from '@better-effect/core';",
      "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    ),
  ),
  accepted(
    '[regression] valid, a class named Error declared in the file is a local base',
    lines('class Error {}', FAILED_CLASS('Error')),
  ),
  accepted(
    '[regression] valid, an imported Error is a local base',
    lines("import { Error } from './errors.ts';", FAILED_CLASS('Error')),
  ),
  accepted(
    '[regression] valid, a parameter named Error is a local base',
    lines('export function make(Error) {', '  return class extends Error {};', '}'),
  ),
  accepted(
    '[regression] valid, a local globalThis hides the platform holder',
    lines('const globalThis = { Error: class {} };', FAILED_CLASS('globalThis.Error')),
  ),
  accepted(
    '[regression] valid, a base built by a call is out of scope',
    lines(
      'declare const mixin: (base: typeof Error) => typeof Error;',
      'export class Failed extends mixin(Error) {}',
    ),
  ),
  accepted(
    '[regression] valid, a base outside the platform error set',
    lines(
      'export class Cache extends Map {}',
      'class Base {}',
      'export class Failed extends Base {}',
    ),
  ),
  accepted(
    '[regression] valid, a computed member base is out of scope',
    "export class Failed extends globalThis['Error'] {}",
  ),
  accepted(
    '[regression] valid, an interface that extends Error builds no class',
    'export interface Failed extends Error { code: string }',
  ),
  ...['src/user.spec.ts', 'src/user.test.ts', 'test/helpers.ts', 'src/__tests__/user.ts'].map(
    (filename) =>
      accepted(
        `[regression] valid, a class that extends Error is exempt in a test file (${filename})`,
        FAILED_CLASS('Error'),
        filename,
      ),
  ),
  {
    ...accepted(
      '[regression] valid, a class that extends Error is exempt in a kernelDirs folder',
      FAILED_CLASS('Error'),
      KERNEL_SCOPE_FILE,
    ),
    options: KERNEL_OPTIONS,
  },
  {
    ...accepted(
      '[regression] valid, a class that extends TypeError is exempt in a kernelDirs folder',
      FAILED_CLASS('TypeError'),
      KERNEL_SCOPE_FILE,
    ),
    options: KERNEL_OPTIONS,
  },
  {
    ...accepted(
      '[regression] valid, a class that extends Error is exempt in a nested kernelDirs folder',
      FAILED_CLASS('Error'),
      'packages/kernel/src/deep/nested.ts',
    ),
    options: KERNEL_OPTIONS,
  },
  accepted(
    'valid, the `unreachable` form of that throw',
    lines(
      "import { op, unreachable } from '@better-effect/core';",
      'export const check = op()(async () => {',
      "  return unreachable('x');",
      '});',
    ),
  ),
  accepted(
    'valid, a NamedError subclass declared in the file or imported (declared)',
    lines(
      "import { NamedError, fail } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound') {}",
      'export const missing = (id) => fail(new NotFound({ id }));',
      'export function check(id) {',
      '  throw new NotFound({ id });',
      '}',
    ),
  ),
  accepted(
    'valid, a NamedError subclass declared in the file or imported (imported)',
    lines(
      "import { fail } from '@better-effect/core';",
      "import { NotFound } from './errors.ts';",
      'export const missing = (id) => fail(new NotFound({ id }));',
      'export function check(id) {',
      '  throw new NotFound({ id });',
      '}',
    ),
  ),
  accepted(
    'valid, the platform error types',
    lines(
      'export function check(kind) {',
      "  if (kind === 1) throw new TypeError('x');",
      "  if (kind === 2) throw new AggregateError([], 'x');",
      "  if (kind === 3) throw new RangeError('x');",
      "  throw new DOMException('x', 'AbortError');",
      '}',
    ),
  ),
  accepted(
    'valid, a local binding named Error (a class of the file)',
    lines(
      'class Error {',
      '  constructor(text) {',
      '    this.text = text;',
      '  }',
      '}',
      "export const made = new Error('x');",
    ),
  ),
  accepted(
    'valid, a local binding named Error (an import)',
    lines("import { Error } from './errors.ts';", "export const made = new Error('x');"),
  ),
  accepted(
    'valid, a local binding named Error (a parameter)',
    lines('export function make(Error) {', "  return new Error('x');", '}'),
  ),
  accepted(
    '[regression] valid, a local Error in a switch discriminant and in decorators',
    lines(
      DEC,
      'class Error {}',
      'export function check() {',
      '  switch (new Error()) { default: break; }',
      '}',
      '@dec(new Error()) export class Sample {',
      '  run(@dec(new Error()) p: string) { return p; }',
      '}',
    ),
  ),
  accepted(
    '[regression] valid, a local value named Error beside a type of that name (a variable)',
    lines(
      'type Error = { code: string };',
      'export function make() {',
      '  const Error = function (text) {',
      '    this.code = text;',
      '  };',
      "  return new Error('x');",
      '}',
    ),
  ),
  accepted(
    '[regression] valid, a local value named Error beside a type of that name (a merged class)',
    lines('interface Error { code: string }', 'class Error {}', 'export const made = new Error();'),
  ),
  ...['src/user.spec.ts', 'src/user.test.ts', 'test/helpers.ts', 'src/__tests__/user.ts'].map(
    (filename) => accepted(`valid, test files are exempt (${filename})`, PLAIN_THROW, filename),
  ),
  accepted(
    'valid, uses of Error that build nothing',
    lines(
      'export function check(value) {',
      '  let failure: Error;',
      '  if (value instanceof Error) failure = value;',
      '  return failure;',
      '}',
      'export function capture(target) {',
      '  Error.captureStackTrace(target);',
      '}',
    ),
  ),
];

runRuleCases(
  'no-generic-error',
  noGenericErrorRule,
  { valid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

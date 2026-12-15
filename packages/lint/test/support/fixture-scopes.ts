import assert from 'node:assert/strict';
import { SCOPE_NAMES } from '../../src/catalogue/scopes.ts';
import type { ScopeName, Scopes } from '../../src/catalogue/scopes.ts';

const KNOWN: Readonly<Partial<Record<ScopeName, readonly string[]>>> = {
  ts: ['**/*.ts'],
  code: ['packages/**/*.ts', 'tools/**/*.ts'],
  src: ['packages/*/src/**/*.ts'],
  'tool-package-src': ['packages/tools/*/src/**/*.ts'],
  lib: ['packages/core/src/**/*.ts', 'packages/kernel/src/**/*.ts'],
  kernel: ['packages/kernel/**'],
  tools: ['tools/**/*.ts'],
  test: ['**/test/**', '**/*.spec.ts'],
  'unreachable-spec': ['packages/core/test/unreachable.spec.ts'],
  'kernel-folder': ['packages/kernel'],
};

function isScopes(value: unknown): value is Scopes {
  if (typeof value !== 'object' || value === null) return false;
  return SCOPE_NAMES.every((name) => Array.isArray(Reflect.get(value, name)));
}

const built: unknown = Object.freeze(
  Object.fromEntries(SCOPE_NAMES.map((name) => [name, KNOWN[name] ?? [`fixture/${name}/**/*.ts`]])),
);
assert(isScopes(built), 'the fixture scopes miss a scope name');

export const FIXTURE_SCOPES: Scopes = built;

import { fail } from 'node:assert/strict';

export type Scope = readonly string[];

export type Scopes = Readonly<Record<string, readonly string[]>>;

export interface RepoLayout {
  readonly scopes: Scopes;
  readonly order: readonly Scope[];
}

export const SCOPE_KEY = '@better-effect/scope';

export interface ScopeRef {
  readonly [SCOPE_KEY]: string;
}

export function scopeRef(name: string): ScopeRef {
  return Object.freeze({ [SCOPE_KEY]: name });
}

export function isKnownScope(name: string, scopes: Scopes): boolean {
  return Object.hasOwn(scopes, name);
}

function globsOf(name: string, scopes: Scopes): readonly string[] {
  if (!isKnownScope(name, scopes)) fail(`unknown scope "${name}"`);
  return scopes[name] ?? [];
}

function scopeOf(value: object): string | undefined {
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== SCOPE_KEY) return undefined;
  const name: unknown = Reflect.get(value, SCOPE_KEY);
  return typeof name === 'string' ? name : undefined;
}

export function expandScope(scope: Scope, scopes: Scopes): readonly string[] {
  return Object.freeze(scope.flatMap((name) => globsOf(name, scopes)));
}

export function expandOptions(value: unknown, scopes: Scopes): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    return Object.freeze(value.map((child: unknown) => expandOptions(child, scopes)));
  }
  const name = scopeOf(value);
  if (name !== undefined) return expandScope([name], scopes);
  return Object.freeze(
    Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, expandOptions(child, scopes)]),
    ),
  );
}

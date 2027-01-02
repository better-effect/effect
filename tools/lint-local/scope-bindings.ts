import { isArray, isRecord } from '@better-effect/kernel/guards';

export interface BindingDefinition {
  readonly type: string;
  readonly node: unknown;
  readonly parent?: unknown;
}

export interface Binding {
  readonly name: string;
  readonly identifiers: readonly unknown[];
  readonly defs: readonly BindingDefinition[];
}

interface BindingReference {
  readonly identifier: unknown;
  readonly resolved: Binding | null;
}

interface BindingScope {
  readonly variables: readonly Binding[];
  readonly references: readonly BindingReference[];
}

function isBindingScope(value: unknown): value is BindingScope {
  return isRecord(value) && isArray(value['variables']) && isArray(value['references']);
}

export function bindingsOf(scopeManager: unknown): ReadonlyMap<unknown, Binding | null> {
  const scopes = isRecord(scopeManager) ? scopeManager['scopes'] : undefined;
  const found = new Map<unknown, Binding | null>();
  for (const { variables, references } of isArray(scopes) ? scopes.filter(isBindingScope) : []) {
    for (const variable of variables) {
      for (const identifier of variable.identifiers) found.set(identifier, variable);
    }
    for (const { identifier, resolved } of references) found.set(identifier, resolved);
  }
  return found;
}

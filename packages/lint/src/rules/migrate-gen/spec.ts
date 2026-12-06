import { quoteOpName } from '../../kit/op-naming.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { contextDestructuring } from '../../kit/text.ts';
import type { ContextMember } from '../../kit/text.ts';

export interface SpecRef {
  readonly error: string;
  readonly deps: string | undefined;
  readonly operand: NodeRecord | undefined;
}

export interface SpecState {
  readonly errorClasses: string[];
  readonly refs: SpecRef[];
  readonly services: Map<string, string>;
  readonly context: Set<ContextMember>;
  readonly serviceVars: Map<string, string>;
  readonly aliases: Map<ContextMember, string>;
}

export function newState(): SpecState {
  return {
    errorClasses: [],
    refs: [],
    services: new Map(),
    context: new Set(),
    serviceVars: new Map(),
    aliases: new Map(),
  };
}

function unique(items: readonly string[]): string[] {
  return [...new Set(items)];
}

export interface ResolvedRef {
  readonly error: string | undefined;
  readonly deps: string | undefined;
}

function serviceDeps(state: SpecState): string[] {
  if (state.services.size === 0) return [];
  const entries = [...state.services].map(([key, klass]) => `${key}: ${klass}`);
  return [`{ ${entries.join('; ')} }`];
}

function refTexts(ref: SpecRef, resolve: ((ref: SpecRef) => ResolvedRef) | undefined): ResolvedRef {
  return resolve === undefined || ref.operand === undefined
    ? { error: ref.error, deps: ref.deps }
    : resolve(ref);
}

function pushText(into: string[], text: string | undefined): void {
  if (text !== undefined && text !== '') into.push(text);
}

function listMember(key: string, items: readonly string[], separator: string): string[] {
  return items.length > 0 ? [`${key}: ${items.join(separator)}`] : [];
}

export function specText(state: SpecState, resolve?: (ref: SpecRef) => ResolvedRef): string {
  const errors = [...state.errorClasses];
  const deps = serviceDeps(state);
  for (const ref of state.refs) {
    const resolved = refTexts(ref, resolve);
    pushText(errors, resolved.error);
    pushText(deps, resolved.deps);
  }
  const members = [
    ...listMember('errors', unique(errors), ' | '),
    ...listMember('deps', unique(deps), ' & '),
  ];
  return members.length === 0 ? '' : `<{ ${members.join('; ')} }>`;
}

export function opText(
  state: SpecState,
  body: string,
  resolve?: (ref: SpecRef) => ResolvedRef,
  name?: string,
  opName = 'op',
): string {
  const context =
    state.context.size === 0 ? '()' : `(${contextDestructuring(state.context, state.aliases)})`;
  return `${opName}${specText(state, resolve)}(${name === undefined ? '' : quoteOpName(name)})(async ${context} => ${body})`;
}

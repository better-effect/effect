import { quoteOpName } from '../../kit/op-naming.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { contextDestructuring } from '../../kit/text.ts';
import type { ContextMember } from '../../kit/text.ts';

/** One sub-operation reference contributing to the spec. */
export interface SpecRef {
  /** Type-query text of the error contribution, e.g. `ErrorOf<typeof load>`. */
  readonly error: string;
  /** Type-query text of the deps contribution, when the operand carries its own deps. */
  readonly deps: string | undefined;
  /** Operand node used to print resolved types in typed mode. */
  readonly operand: NodeRecord | undefined;
}

/** Everything collected while rewriting one generator body. */
export interface SpecState {
  readonly errorClasses: string[];
  readonly refs: SpecRef[];
  readonly services: Map<string, string>;
  readonly context: Set<ContextMember>;
  readonly serviceVars: Map<string, string>;
  /** Context members renamed in the destructuring because a body-level local already uses the name. */
  readonly aliases: Map<ContextMember, string>;
}

/** Fresh collector. */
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

/** Resolved texts for one ref in typed mode. */
export interface ResolvedRef {
  readonly error: string | undefined;
  readonly deps: string | undefined;
}

/** The `{ key: Service }` deps entry of the service tags, or nothing when the body reads none. */
function serviceDeps(state: SpecState): string[] {
  if (state.services.size === 0) return [];
  const entries = [...state.services].map(([key, klass]) => `${key}: ${klass}`);
  return [`{ ${entries.join('; ')} }`];
}

/** Texts of one ref: resolved in typed mode when it has an operand, else its type queries. */
function refTexts(ref: SpecRef, resolve: ((ref: SpecRef) => ResolvedRef) | undefined): ResolvedRef {
  return resolve === undefined || ref.operand === undefined
    ? { error: ref.error, deps: ref.deps }
    : resolve(ref);
}

function pushText(into: string[], text: string | undefined): void {
  if (text !== undefined && text !== '') into.push(text);
}

/** `key: a <separator> b` for a non-empty list, or nothing. */
function listMember(key: string, items: readonly string[], separator: string): string[] {
  return items.length > 0 ? [`${key}: ${items.join(separator)}`] : [];
}

/** Builds the `<{ errors: ...; deps: ... }>` text, or an empty string when the spec has no members. */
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

/** The final `op<...>('name')(async (...) => body)` text (SP-15); without a `name` the op is `op<...>()(...)`. */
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

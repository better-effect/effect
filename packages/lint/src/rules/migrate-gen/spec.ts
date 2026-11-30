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

/** Builds the `<{ errors: ...; deps: ... }>` text, or an empty string when the spec has no members. */
export function specText(state: SpecState, resolve?: (ref: SpecRef) => ResolvedRef): string {
  const errors = [...state.errorClasses];
  const deps: string[] = [];
  if (state.services.size > 0) {
    const entries = [...state.services].map(([key, klass]) => `${key}: ${klass}`);
    deps.push(`{ ${entries.join('; ')} }`);
  }
  for (const ref of state.refs) {
    const resolved: ResolvedRef =
      resolve === undefined || ref.operand === undefined
        ? { error: ref.error, deps: ref.deps }
        : resolve(ref);
    if (resolved.error !== undefined && resolved.error !== '') errors.push(resolved.error);
    if (resolved.deps !== undefined && resolved.deps !== '') deps.push(resolved.deps);
  }
  const members: string[] = [];
  const errorList = unique(errors);
  const depList = unique(deps);
  if (errorList.length > 0) members.push(`errors: ${errorList.join(' | ')}`);
  if (depList.length > 0) members.push(`deps: ${depList.join(' & ')}`);
  return members.length === 0 ? '' : `<{ ${members.join('; ')} }>`;
}

/**
 * The final `op<...>()(async (...) => body)` text; a `name` makes the body a named async function expression
 * (`async function name(...) { ... }`, the body then being a block).
 */
export function opText(
  state: SpecState,
  body: string,
  resolve?: (ref: SpecRef) => ResolvedRef,
  name?: string,
): string {
  const context =
    state.context.size === 0 ? '()' : `(${contextDestructuring(state.context, state.aliases)})`;
  const fn =
    name === undefined ? `async ${context} => ${body}` : `async function ${name}${context} ${body}`;
  return `op${specText(state, resolve)}()(${fn})`;
}

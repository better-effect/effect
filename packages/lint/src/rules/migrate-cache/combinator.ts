import { asNode, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { pipeAccessOf } from './runner.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/**
 * An Effect combinator applied to a construction (T-1399): `Effect.map` or `Effect.flatMap` with its function, which
 * the rewrite can apply to the memo, or a fallback for any other combinator or a `.pipe` (a memo is a plain function:
 * it has no `.pipe` and no combinator receives it as an effect).
 */
export type CombinatorSite =
  | { readonly kind: 'map' | 'flatMap'; readonly call: NodeRecord; readonly fn: NodeRecord }
  | { readonly kind: 'fallback' };

const FALLBACK: CombinatorSite = Object.freeze({ kind: 'fallback' });

/** Effect combinators the rule looks at; only `map` and `flatMap` have a rewrite. */
const COMBINATORS: ReadonlySet<string> = new Set(['map', 'flatMap', 'andThen', 'tap']);

/** A combinator call around a construction: the expression that yields its result, the member and its other operands. */
interface Applied {
  readonly call: NodeRecord;
  readonly member: string | undefined;
  readonly operands: readonly NodeRecord[];
}

/** The Effect combinator member `callee` names (`Effect.map`, an alias, a named import); undefined for anything else. */
function combinatorMember(callee: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(callee)) return undefined;
  const member = resolveEffectMember(asNode(callee), bindings);
  return member?.module === 'Effect' && COMBINATORS.has(member.member) ? member.member : undefined;
}

/** `Effect.map(construction, fn)`: the construction as the first argument of a data-first combinator. */
function dataFirst(construction: NodeRecord, bindings: Bindings): Applied | undefined {
  const call = parentOf(construction);
  if (call?.['type'] !== 'CallExpression') return undefined;
  const [first, ...operands] = call['arguments'] as readonly NodeRecord[];
  const member = first === construction ? combinatorMember(call['callee'], bindings) : undefined;
  return member === undefined ? undefined : { call, member, operands };
}

/** `construction.pipe(...)`: a pipe method call on the construction, with no member (migrate-pipe unfolds it first). */
function piped(construction: NodeRecord): Applied | undefined {
  const access = pipeAccessOf(construction);
  const call = access === undefined ? undefined : parentOf(access);
  return call !== undefined && call['callee'] === access
    ? { call, member: undefined, operands: [] }
    : undefined;
}

/**
 * The Effect combinator a construction is handed to: `Effect.map(C, f)` or `Effect.flatMap(C, f)`. `andThen`, `tap`,
 * extra operands and `C.pipe(...)` are a fallback: in the codemod migrate-pipe first unfolds the pipe into data-first
 * calls, so a `yield*` of it reaches migrate-gen before the memo is written. Undefined when no combinator and no
 * `.pipe` receives the construction. Call it after the runner check: `C.pipe(Effect.runSync)` is a runner.
 */
export function effectCombinatorOf(
  construction: NodeRecord,
  bindings: Bindings,
): CombinatorSite | undefined {
  const applied = dataFirst(construction, bindings) ?? piped(construction);
  if (applied === undefined) return undefined;
  const { call, member, operands } = applied;
  const [fn] = operands;
  if (member !== 'map' && member !== 'flatMap') return FALLBACK;
  if (operands.length !== 1 || fn === undefined || fn['type'] === 'SpreadElement') return FALLBACK;
  return { kind: member, call, fn };
}

import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** An `Effect.gen` / `Effect.fn` / `Effect.fnUntraced` call whose generator can be rewritten. */
export interface GenSite {
  /** `gen` has no parameters to carry over; `fn` moves them to an outer arrow function. */
  readonly kind: 'gen' | 'fn';
  /** The generator function expression. */
  readonly fn: NodeRecord;
}

/** Outcome of looking at a call. */
export type SiteLookup =
  | { readonly kind: 'none' }
  | { readonly kind: 'manual' }
  | { readonly kind: 'site'; readonly site: GenSite };

const NONE: SiteLookup = { kind: 'none' };
const MANUAL: SiteLookup = { kind: 'manual' };

/** True for a generator function expression (async or not). */
export function isGeneratorFn(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'FunctionExpression' && node['generator'] === true;
}

function resolveCallee(callee: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function fromArgs(args: readonly unknown[], kind: 'gen' | 'fn'): SiteLookup {
  const fn: unknown = args[0];
  if (args.length !== 1 || !isGeneratorFn(fn)) return MANUAL;
  if (fn['async'] === true || fn['returnType'] != null || fn['typeParameters'] != null) {
    return MANUAL;
  }
  return { kind: 'site', site: { kind, fn } };
}

/** Classifies a call as a rewritable generator site, a manual shape, or something this rule ignores. */
export function lookupSite(call: NodeRecord, bindings: Bindings): SiteLookup {
  if (call['type'] !== 'CallExpression') return NONE;
  const args = call['arguments'] as readonly unknown[];
  const callee = call['callee'];
  if (isRecord(callee) && callee['type'] === 'CallExpression') {
    const inner = resolveCallee(callee['callee'], bindings);
    return inner?.module === 'Effect' && inner.member === 'fn' ? fromArgs(args, 'fn') : NONE;
  }
  const used = resolveCallee(callee, bindings);
  if (used?.module !== 'Effect') return NONE;
  if (used.member === 'gen') return fromArgs(args, 'gen');
  if (used.member === 'fnUntraced') return fromArgs(args, 'fn');
  if (used.member === 'fn' && isGeneratorFn(args[0])) return fromArgs(args, 'fn');
  return NONE;
}

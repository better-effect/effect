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
  /** Name of the op (SP-15): the `'span'` string of `Effect.fn('span')`, else the generator's own name. */
  readonly name: string | undefined;
}

/** Outcome of looking at a call. */
export type SiteLookup =
  | { readonly kind: 'none' }
  | { readonly kind: 'manual'; readonly messageId: 'fallbackGenShape' | 'fallbackYield' }
  | { readonly kind: 'site'; readonly site: GenSite };

const NONE: SiteLookup = { kind: 'none' };
const SHAPE: SiteLookup = { kind: 'manual', messageId: 'fallbackGenShape' };
const YIELD: SiteLookup = { kind: 'manual', messageId: 'fallbackYield' };

function generatorName(fn: NodeRecord): string | undefined {
  const id = fn['id'];
  return isRecord(id) && typeof id['name'] === 'string' && id['name'] !== ''
    ? id['name']
    : undefined;
}

/** `function* () {...}.bind(x)`: the usual way to carry `this` into a generator. */
function isBoundGenerator(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const callee = node['callee'];
  return (
    isRecord(callee) && callee['type'] === 'MemberExpression' && isGeneratorFn(callee['object'])
  );
}

/** True for a generator function expression (async or not). */
export function isGeneratorFn(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'FunctionExpression' && node['generator'] === true;
}

function resolveCallee(callee: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function fromArgs(args: readonly unknown[], kind: 'gen' | 'fn', span?: string): SiteLookup {
  const fn: unknown = args[0];
  if (args.length === 1 && isBoundGenerator(fn)) return YIELD;
  if (args.length !== 1 || !isGeneratorFn(fn)) return SHAPE;
  if (fn['async'] === true) return YIELD;
  if (fn['returnType'] != null || fn['typeParameters'] != null) return SHAPE;
  const name = kind === 'gen' ? undefined : (span ?? generatorName(fn));
  return { kind: 'site', site: { kind, fn, name } };
}

/** The `'span'` string of `Effect.fn('span')`, verbatim. */
function spanName(call: NodeRecord): string | undefined {
  const args = call['arguments'] as readonly unknown[];
  const first = args[0];
  if (args.length !== 1 || !isRecord(first) || typeof first['value'] !== 'string') return undefined;
  return first['value'] === '' ? undefined : first['value'];
}

/** Classifies a call as a rewritable generator site, a manual shape, or something this rule ignores. */
export function lookupSite(call: NodeRecord, bindings: Bindings): SiteLookup {
  if (call['type'] !== 'CallExpression') return NONE;
  const args = call['arguments'] as readonly unknown[];
  const callee = call['callee'];
  if (isRecord(callee) && callee['type'] === 'CallExpression') {
    const inner = resolveCallee(callee['callee'], bindings);
    return inner?.module === 'Effect' && inner.member === 'fn'
      ? fromArgs(args, 'fn', spanName(callee))
      : NONE;
  }
  const used = resolveCallee(callee, bindings);
  if (used?.module !== 'Effect') return NONE;
  if (used.member === 'gen') return fromArgs(args, 'gen');
  if (used.member === 'fnUntraced') return fromArgs(args, 'fn');
  if (used.member === 'fn' && isGeneratorFn(args[0])) return fromArgs(args, 'fn');
  return NONE;
}

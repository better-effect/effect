import { asNode, isRecord, parentOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { pipeAccessOf } from './runner.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export type CombinatorSite =
  | { readonly kind: 'map' | 'flatMap'; readonly call: NodeRecord; readonly fn: NodeRecord }
  | { readonly kind: 'fallback' };

const FALLBACK: CombinatorSite = Object.freeze({ kind: 'fallback' });

const COMBINATORS: ReadonlySet<string> = new Set(['map', 'flatMap', 'andThen', 'tap']);

interface Applied {
  readonly call: NodeRecord;
  readonly member: string | undefined;
  readonly operands: readonly NodeRecord[];
}

function combinatorMember(callee: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(callee)) return undefined;
  const member = resolveEffectMember(asNode(callee), bindings);
  return member?.module === 'Effect' && COMBINATORS.has(member.member) ? member.member : undefined;
}

function dataFirst(construction: NodeRecord, bindings: Bindings): Applied | undefined {
  const call = parentOf(construction);
  if (call?.['type'] !== 'CallExpression') return undefined;
  const [first, ...operands] = nodesOf(call['arguments']);
  const member = first === construction ? combinatorMember(call['callee'], bindings) : undefined;
  return member === undefined ? undefined : { call, member, operands };
}

function piped(construction: NodeRecord): Applied | undefined {
  const access = pipeAccessOf(construction);
  const call = access === undefined ? undefined : parentOf(access);
  return call !== undefined && call['callee'] === access
    ? { call, member: undefined, operands: [] }
    : undefined;
}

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

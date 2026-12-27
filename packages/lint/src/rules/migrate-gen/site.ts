import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { listOf } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export interface GenSite {
  readonly kind: 'gen' | 'fn';
  readonly fn: NodeRecord;
  readonly name: string | undefined;
}

export type SiteLookup =
  | { readonly kind: 'none' }
  | { readonly kind: 'manual'; readonly messageId: 'fallbackGenShape' | 'fallbackYield' }
  | { readonly kind: 'site'; readonly site: GenSite };

const NONE: SiteLookup = Object.freeze({ kind: 'none' });
const SHAPE: SiteLookup = Object.freeze({ kind: 'manual', messageId: 'fallbackGenShape' });
const YIELD: SiteLookup = Object.freeze({ kind: 'manual', messageId: 'fallbackYield' });

function generatorName(fn: NodeRecord): string | undefined {
  const id = fn['id'];
  return isRecord(id) && typeof id['name'] === 'string' && id['name'] !== ''
    ? id['name']
    : undefined;
}

function isBoundGenerator(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const callee = node['callee'];
  return (
    isRecord(callee) && callee['type'] === 'MemberExpression' && isGeneratorFn(callee['object'])
  );
}

export function isGeneratorFn(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'FunctionExpression' && node['generator'] === true;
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

function spanName(call: NodeRecord): string | undefined {
  const args = listOf(call['arguments']);
  const first = args[0];
  if (args.length !== 1 || !isRecord(first) || typeof first['value'] !== 'string') return undefined;
  return first['value'] === '' ? undefined : first['value'];
}

function memberSite(member: string, args: readonly unknown[]): SiteLookup {
  if (member === 'gen') return fromArgs(args, 'gen');
  if (member === 'fnUntraced') return fromArgs(args, 'fn');
  return member === 'fn' && isGeneratorFn(args[0]) ? fromArgs(args, 'fn') : NONE;
}

export function lookupSite(call: NodeRecord, bindings: Bindings): SiteLookup {
  if (call['type'] !== 'CallExpression') return NONE;
  const args = listOf(call['arguments']);
  const callee = call['callee'];
  if (isRecord(callee) && callee['type'] === 'CallExpression') {
    return isMember(effectMemberOf(callee['callee'], bindings), 'Effect', 'fn')
      ? fromArgs(args, 'fn', spanName(callee))
      : NONE;
  }
  const used = effectMemberOf(callee, bindings);
  return used?.module === 'Effect' ? memberSite(used.member, args) : NONE;
}

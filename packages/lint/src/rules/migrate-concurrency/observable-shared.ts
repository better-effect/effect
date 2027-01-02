import { isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { GateEdit } from './gate.ts';
import { resolvedCallMember } from './gate-bindings.ts';
import type { GateEnv } from './gate-bindings.ts';

export interface ValueType {
  readonly isUnion: boolean;
  readonly mayBeUndefined: boolean;
  readonly isAbsent: boolean;
  readonly isOption: boolean;
}

export interface ObservableEnv extends GateEnv {
  readonly valueTypeOf: (node: NodeRecord, isUpdater?: boolean) => ValueType | undefined;
}

export const UNDEFINED_VALUE = 'its value can be `undefined`, which a topic does not carry';
export const OPTION_VALUE = 'its value is an `Option` of Effect, which has no automatic rewrite';

export type Step =
  | { readonly kind: 'edits'; readonly edits: readonly GateEdit[] }
  | { readonly kind: 'pending' }
  | { readonly kind: 'refused'; readonly reason: string };

export interface Held {
  readonly name: string;
  readonly topicName: string;
  readonly statement: NodeRecord;
  readonly id: NodeRecord;
  readonly value: NodeRecord;
  readonly call: NodeRecord;
}

export interface Write {
  readonly applies: boolean;
  readonly reads?: 'before' | 'after';
}

export interface Declared {
  readonly statement: NodeRecord;
  readonly id: NodeRecord;
}

const MODULE = 'SubscriptionRef';
const BLOCKS: ReadonlySet<string> = new Set(['Program', 'BlockStatement', 'StaticBlock']);

export const WRITES: ReadonlyMap<string, Write> = new Map<string, Write>([
  ['set', { applies: false }],
  ['update', { applies: true }],
  ['getAndSet', { applies: false, reads: 'before' }],
  ['getAndUpdate', { applies: true, reads: 'before' }],
  ['setAndGet', { applies: false, reads: 'after' }],
  ['updateAndGet', { applies: true, reads: 'after' }],
]);

export function isWrittenUndefined(node: NodeRecord): boolean {
  return nameOf(node) === 'undefined' || node['operator'] === 'void';
}

export const refused = (reason: string): Step => ({ kind: 'refused', reason });
export const edited = (...edits: readonly GateEdit[]): Step => ({ kind: 'edits', edits });

export function memberOf(env: ObservableEnv, call: NodeRecord): string | undefined {
  if (call['type'] !== 'CallExpression') return undefined;
  const member = resolvedCallMember(call, env.bindings);
  return member?.module === MODULE ? member.member : undefined;
}

export function isCallOf(
  env: ObservableEnv,
  call: unknown,
  module: string,
  member: string,
): boolean {
  if (!isRecord(call) || call['type'] !== 'CallExpression') return false;
  const found = resolvedCallMember(call, env.bindings);
  return found?.module === module && found.member === member;
}

export function nameOf(node: NodeRecord | undefined): string | undefined {
  return node?.['type'] === 'Identifier' ? String(node['name']) : undefined;
}

export function isBlock(node: NodeRecord | undefined): boolean {
  return BLOCKS.has(String(node?.['type']));
}

export function onlyDeclaration(value: NodeRecord): Declared | undefined {
  const declarator = parentOf(value);
  if (declarator?.['type'] !== 'VariableDeclarator') return undefined;
  const statement = parentOf(declarator);
  const id = declarator['id'];
  if (statement === undefined || !isRecord(id)) return undefined;
  return nodesOf(statement['declarations']).length === 1 && isBlock(parentOf(statement))
    ? { statement, id }
    : undefined;
}

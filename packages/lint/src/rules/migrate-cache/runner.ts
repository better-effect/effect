import { asNode, isRecord, parentOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { programOf } from './hoist.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export type RunnerSite =
  | { readonly kind: 'drop'; readonly replaced: NodeRecord }
  | { readonly kind: 'fallback' };

const EFFECT_RUNNERS: ReadonlySet<string> = new Set([
  'runSync',
  'runPromise',
  'runSyncExit',
  'runPromiseExit',
  'runFork',
  'runCallback',
]);

const FALLBACK: RunnerSite = Object.freeze({ kind: 'fallback' });

interface RunnerCall {
  readonly call: NodeRecord;
  readonly member: string;
  readonly alone: boolean;
  readonly known: boolean;
}

interface RunnerName {
  readonly member: string;
  readonly known: boolean;
}

function isRuntimeMake(init: unknown, bindings: Bindings): boolean {
  if (!isRecord(init) || init['type'] !== 'CallExpression' || !isRecord(init['callee'])) {
    return false;
  }
  const make = resolveEffectMember(asNode(init['callee']), bindings);
  return make?.module === 'ManagedRuntime' && make.member === 'make';
}

function isFileRuntime(receiver: NodeRecord, bindings: Bindings): boolean {
  const program = receiver['type'] === 'Identifier' ? programOf(receiver) : undefined;
  if (program === undefined) return false;
  const declared = descendantsOf(program).filter(
    (node) =>
      node['type'] === 'VariableDeclarator' &&
      isRecord(node['id']) &&
      node['id']['name'] === receiver['name'],
  );
  return declared.length === 1 && isRuntimeMake(declared[0]?.['init'], bindings);
}

function receiverRunner(callee: NodeRecord, bindings: Bindings): RunnerName | undefined {
  const property = callee['property'];
  const object = callee['object'];
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (!isRecord(property) || !isRecord(object)) return undefined;
  const name = property['name'];
  if (typeof name !== 'string' || !EFFECT_RUNNERS.has(name)) return undefined;
  return { member: name, known: isFileRuntime(object, bindings) };
}

function runnerMember(node: unknown, bindings: Bindings): RunnerName | undefined {
  if (!isRecord(node)) return undefined;
  const member = resolveEffectMember(asNode(node), bindings);
  if (member === undefined) return receiverRunner(node, bindings);
  return member.module === 'Effect' && EFFECT_RUNNERS.has(member.member)
    ? { member: member.member, known: true }
    : undefined;
}

function directRunner(construction: NodeRecord, bindings: Bindings): RunnerCall | undefined {
  const call = parentOf(construction);
  if (call?.['type'] !== 'CallExpression') return undefined;
  const args = nodesOf(call['arguments']);
  const member = args.includes(construction) ? runnerMember(call['callee'], bindings) : undefined;
  return member === undefined ? undefined : { call, ...member, alone: args.length === 1 };
}

export function pipeAccessOf(construction: NodeRecord): NodeRecord | undefined {
  const access = parentOf(construction);
  if (access?.['type'] !== 'MemberExpression') return undefined;
  const property = access['property'];
  const named = access['computed'] !== true && isRecord(property) && property['name'] === 'pipe';
  return named && access['object'] === construction ? access : undefined;
}

function pipedRunner(construction: NodeRecord, bindings: Bindings): RunnerCall | undefined {
  const access = pipeAccessOf(construction);
  const call = access === undefined ? undefined : parentOf(access);
  if (call === undefined || call['callee'] !== access) return undefined;
  const args = nodesOf(call['arguments']);
  const member = args.length === 1 ? runnerMember(args[0], bindings) : undefined;
  return member === undefined ? undefined : { call, ...member, alone: true };
}

function awaitOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  return parent?.['type'] === 'AwaitExpression' && parent['argument'] === call ? parent : undefined;
}

export function effectRunnerOf(
  construction: NodeRecord,
  bindings: Bindings,
): RunnerSite | undefined {
  const runner = directRunner(construction, bindings) ?? pipedRunner(construction, bindings);
  if (runner === undefined) return undefined;
  if (!runner.alone || !runner.known) return FALLBACK;
  if (runner.member === 'runSync') return { kind: 'drop', replaced: runner.call };
  const awaited = runner.member === 'runPromise' ? awaitOf(runner.call) : undefined;
  return awaited === undefined ? FALLBACK : { kind: 'drop', replaced: awaited };
}

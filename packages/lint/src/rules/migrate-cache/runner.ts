import { asNode, asRecord, isRecord, parentOf, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { SourceCode } from '@oxlint/plugins';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export interface RunnerFile {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
}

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

function isFileRuntime(receiver: NodeRecord, file: RunnerFile): boolean {
  if (receiver['type'] !== 'Identifier') return false;
  const variable = visibleVariable(scopeAt(file.sourceCode, receiver), String(receiver['name']));
  if (variable === undefined || variable.defs.length !== 1) return false;
  const declaration = variable.defs[0]?.node;
  if (!isRecord(declaration) || declaration['type'] !== 'VariableDeclarator') return false;
  const id = declaration['id'];
  if (
    !isRecord(id) ||
    id['name'] !== receiver['name'] ||
    !isRuntimeMake(declaration['init'], file.bindings)
  ) {
    return false;
  }
  const first = rangeOf(id)[0];
  return !variable.references.some(
    (reference) => reference.isWrite() && rangeOf(asRecord(reference.identifier))[0] > first,
  );
}

function receiverRunner(callee: NodeRecord, file: RunnerFile): RunnerName | undefined {
  const property = callee['property'];
  const object = callee['object'];
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (!isRecord(property) || !isRecord(object)) return undefined;
  const name = property['name'];
  if (typeof name !== 'string' || !EFFECT_RUNNERS.has(name)) return undefined;
  return { member: name, known: isFileRuntime(object, file) };
}

function runnerMember(node: unknown, file: RunnerFile): RunnerName | undefined {
  if (!isRecord(node)) return undefined;
  const member = resolveEffectMember(asNode(node), file.bindings);
  if (member === undefined) return receiverRunner(node, file);
  return member.module === 'Effect' && EFFECT_RUNNERS.has(member.member)
    ? { member: member.member, known: true }
    : undefined;
}

function directRunner(construction: NodeRecord, file: RunnerFile): RunnerCall | undefined {
  const call = parentOf(construction);
  if (call?.['type'] !== 'CallExpression') return undefined;
  const args = nodesOf(call['arguments']);
  const member = args.includes(construction) ? runnerMember(call['callee'], file) : undefined;
  return member === undefined ? undefined : { call, ...member, alone: args.length === 1 };
}

export function pipeAccessOf(construction: NodeRecord): NodeRecord | undefined {
  const access = parentOf(construction);
  if (access?.['type'] !== 'MemberExpression') return undefined;
  const property = access['property'];
  const named = access['computed'] !== true && isRecord(property) && property['name'] === 'pipe';
  return named && access['object'] === construction ? access : undefined;
}

function pipedRunner(construction: NodeRecord, file: RunnerFile): RunnerCall | undefined {
  const access = pipeAccessOf(construction);
  const call = access === undefined ? undefined : parentOf(access);
  if (call === undefined || call['callee'] !== access) return undefined;
  const args = nodesOf(call['arguments']);
  const member = args.length === 1 ? runnerMember(args[0], file) : undefined;
  return member === undefined ? undefined : { call, ...member, alone: true };
}

function awaitOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  return parent?.['type'] === 'AwaitExpression' && parent['argument'] === call ? parent : undefined;
}

export function effectRunnerOf(construction: NodeRecord, file: RunnerFile): RunnerSite | undefined {
  const runner = directRunner(construction, file) ?? pipedRunner(construction, file);
  if (runner === undefined) return undefined;
  if (!runner.alone || !runner.known) return FALLBACK;
  if (runner.member === 'runSync') return { kind: 'drop', replaced: runner.call };
  const awaited = runner.member === 'runPromise' ? awaitOf(runner.call) : undefined;
  return awaited === undefined ? FALLBACK : { kind: 'drop', replaced: awaited };
}

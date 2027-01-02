import { asNode, childNodes, isRecord, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../../kit/effect-bindings.ts';
import { keyName } from '../../kit/failure-provenance.ts';
import { freshName, importedGateLocals } from './gate-bindings.ts';
import type { GateEnv } from './gate-bindings.ts';
import {
  AS_VALUE,
  awaitedUseOf,
  delegatedYield,
  editsOverlap,
  gateImportPlan,
  makerHolder,
  makerName,
  makerReplacementRange,
  preserveComments,
} from './gate.ts';
import type { GatePlan, MakerHolder } from './gate.ts';
import {
  COUNT,
  GUARDS,
  HIDES_SIGNAL,
  NEEDS_USE,
  NESTED,
  OUTSIDE,
  STRAY,
  capacityOf,
  effectfulKey,
  fullKey,
  isMaker,
  makerIn,
  onlyArgument,
  plainName,
  unwrapParens,
} from './semaphore-follow.ts';
import { classifyUses, referencesGuard } from './semaphore-use.ts';
import type { Classified, Locals } from './semaphore-use.ts';

export { makerIn };

const manual = (name: string, reason: string): GatePlan => ({ kind: 'manual', name, reason });

function isHeldName(node: NodeRecord): boolean {
  if (node['type'] !== 'Identifier') return false;
  const parent = parentOf(node);
  if (
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === node &&
    parent['computed'] !== true
  ) {
    return false;
  }
  const key = parent?.['type'] === 'Property' && parent['key'] === node;
  return !(key && parent['shorthand'] !== true);
}

function isManualPlan(env: GateEnv, call: NodeRecord | undefined): boolean {
  return call !== undefined && planSemaphore(env, call)?.kind === 'manual';
}

function blocksNode(env: GateEnv, node: NodeRecord): boolean {
  if (node['type'] === 'CallExpression' && isManualPlan(env, node)) return true;
  if (!isHeldName(node)) return false;
  return isManualPlan(env, makerIn(env, node, new Set()));
}

export function blockedBySemaphore(env: GateEnv, fn: NodeRecord): boolean {
  const stack = [...childNodes(fn)];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    if (blocksNode(env, node)) return true;
    for (const child of childNodes(node)) stack.push(child);
  }
  return false;
}

function effectfulReady(env: GateEnv, call: NodeRecord): boolean {
  return (
    awaitedUseOf(env, call) !== undefined ||
    (delegatedYield(call) !== undefined && isInsideEffectGenerator(asNode(call), env.bindings))
  );
}

function localSuffix(base: string, attempt: number): string {
  if (attempt === 0) return base;
  if (attempt === 1) return `${base}Op`;
  return `${base}Op${String(attempt)}`;
}

function freshLocal(env: GateEnv, base: string): string {
  return freshName(env.sourceCode, (attempt) => localSuffix(base, attempt));
}

function outsideWrite(held: MakerHolder | GatePlan): MakerHolder | GatePlan {
  if ('kind' in held && held.kind === 'manual' && held.reason === AS_VALUE) {
    return manual(held.name, OUTSIDE);
  }
  return held;
}

function signalHidden(env: GateEnv, held: MakerHolder): boolean {
  return (
    importedGateLocals(env.sourceCode, 'semaphore').includes('signal') && referencesGuard(env, held)
  );
}

function readyPlan(
  env: GateEnv,
  call: NodeRecord,
  name: string,
  factory: string,
  classified: Exclude<Classified, { readonly reason: string }>,
): GatePlan {
  if (classified.pending || isInsideEffectGenerator(asNode(call), env.bindings)) {
    return { kind: 'pending', name };
  }
  if (editsOverlap(classified.edits, makerReplacementRange(call))) return manual(name, NESTED);
  const imported = gateImportPlan(env, call, name, 'semaphore');
  if (imported.kind !== 'ready') return imported;
  const range = makerReplacementRange(call);
  const edits = [...classified.edits];
  edits.unshift({
    range,
    text: preserveComments(env, range, `${imported.local}(${factory})`),
  });
  edits.unshift(...imported.edits);
  return { kind: 'auto', name, edits };
}

function planMaker(env: GateEnv, call: NodeRecord): GatePlan {
  const effectful = effectfulKey(fullKey(env, call));
  if (effectful && !effectfulReady(env, call)) {
    return manual(makerName(call, 'semaphore'), NEEDS_USE);
  }
  const capacity = capacityOf(env, call);
  if (capacity === undefined) return manual(makerName(call, 'semaphore'), COUNT);
  const held = outsideWrite(makerHolder(env, call, effectful, 'semaphore'));
  if ('kind' in held) return held;
  if (signalHidden(env, held)) return manual(held.name, HIDES_SIGNAL);
  const names: Locals = {
    receiver: held.name,
    guarded: freshLocal(env, 'guarded'),
    permit: freshLocal(env, 'permit'),
  };
  const classified = classifyUses(env, held, capacity.value, names);
  if ('reason' in classified) return manual(held.name, classified.reason);
  return readyPlan(env, call, held.name, capacity.text, classified);
}

function strayGuard(env: GateEnv, call: NodeRecord): GatePlan | undefined {
  const key = fullKey(env, call);
  if (key === undefined || !GUARDS.has(key)) return undefined;
  const receiver = nodesOf(call['arguments'])[0];
  if (
    receiver !== undefined &&
    receiver['type'] !== 'SpreadElement' &&
    makerIn(env, receiver, new Set()) !== undefined
  ) {
    return undefined;
  }
  const name =
    receiver === undefined || receiver['type'] === 'SpreadElement'
      ? 'semaphore'
      : (plainName(receiver) ?? 'semaphore');
  return manual(name, STRAY);
}

export function planSemaphore(env: GateEnv, call: NodeRecord): GatePlan | undefined {
  return isMaker(env, call) ? planMaker(env, call) : strayGuard(env, call);
}

interface GuardMethod {
  readonly name: string;
  readonly module: boolean;
  readonly object: NodeRecord;
}

function isGuardName(member: string | undefined): member is 'withPermit' | 'withPermits' {
  return member === 'withPermit' || member === 'withPermits';
}

function moduleMethod(env: GateEnv, node: NodeRecord): GuardMethod | undefined {
  const resolved = resolveEffectMember(asNode(node), env.bindings);
  if (resolved?.module !== 'Semaphore' || !isGuardName(resolved.member)) return undefined;
  return { name: resolved.member, module: true, object: node };
}

function instanceMethod(env: GateEnv, node: NodeRecord): GuardMethod | undefined {
  if (!isRecord(node['object'])) return undefined;
  const name = keyName(node);
  if (!isGuardName(name)) return undefined;
  const resolved = resolveEffectMember(asNode(node), env.bindings);
  const same = resolved?.module === 'Semaphore' && resolved.member === name;
  return { name, module: same, object: node['object'] };
}

function methodOf(env: GateEnv, callee: NodeRecord): GuardMethod | undefined {
  const node = unwrapParens(callee);
  if (node['type'] === 'Identifier') return moduleMethod(env, node);
  if (node['type'] !== 'MemberExpression') return undefined;
  return instanceMethod(env, node);
}

interface GuardShape {
  readonly receiver: NodeRecord;
  readonly work: NodeRecord | undefined;
}

function curriedGuard(env: GateEnv, callee: NodeRecord, call: NodeRecord): GuardShape | undefined {
  const inner = callee['callee'];
  if (!isRecord(inner)) return undefined;
  const method = methodOf(env, inner);
  if (method?.name !== 'withPermits') return undefined;
  const receiver = method.module ? nodesOf(callee['arguments'])[0] : method.object;
  if (receiver === undefined) return undefined;
  return { receiver, work: onlyArgument(call) };
}

function directGuard(env: GateEnv, callee: NodeRecord, call: NodeRecord): GuardShape | undefined {
  const method = methodOf(env, callee);
  if (method === undefined) return undefined;
  if (!method.module) {
    return method.name === 'withPermit'
      ? { receiver: method.object, work: onlyArgument(call) }
      : undefined;
  }
  const args = nodesOf(call['arguments']);
  const receiver = args[0];
  if (receiver === undefined) return undefined;
  if (method.name === 'withPermit') return { receiver, work: args[1] };
  return args.length >= 3 ? { receiver, work: args[2] } : undefined;
}

function describedGuard(env: GateEnv, call: NodeRecord): GuardShape | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  return callee['type'] === 'CallExpression'
    ? curriedGuard(env, callee, call)
    : directGuard(env, callee, call);
}

export type SemaphoreOperand =
  | { readonly kind: 'maker' }
  | { readonly kind: 'guard'; readonly work: NodeRecord };

export function semaphoreOperand(call: NodeRecord, env: GateEnv): SemaphoreOperand | undefined {
  if (isMaker(env, call)) return { kind: 'maker' };
  const parsed = describedGuard(env, call);
  if (parsed?.work === undefined || makerIn(env, parsed.receiver, new Set()) === undefined) {
    return undefined;
  }
  return { kind: 'guard', work: parsed.work };
}

export function ownsSemaphoreUse(call: NodeRecord, env: GateEnv): boolean {
  const callee = call['callee'];
  if (!isRecord(callee)) return false;
  const method = methodOf(env, callee);
  const moduleCall =
    method?.module === true || fullKey(env, call)?.startsWith('Semaphore.') === true;
  const receiver = moduleCall ? nodesOf(call['arguments'])[0] : method?.object;
  return (
    receiver !== undefined &&
    receiver['type'] !== 'SpreadElement' &&
    makerIn(env, receiver, new Set()) !== undefined
  );
}

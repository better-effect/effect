import { childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { GateEnv } from './gate-bindings.ts';
import {
  NOT_SIGNAL,
  addUniqueEdit,
  awaitedUseOf,
  delegatedYield,
  preserveComments,
  signalEdit,
} from './gate.ts';
import type { GateEdit, MakerHolder } from './gate.ts';
import {
  ABOVE,
  COUNT,
  GUARDS,
  MIXED,
  OUTSIDE,
  REASSIGNED,
  WORK,
  climbed,
  fullKey,
  hidesSignal,
  isOptional,
  isRewritten,
  literalMethod,
  onlyArgument,
  plainName,
  positiveLiteral,
  unwrapParens,
} from './semaphore-follow.ts';

interface Attempt {
  readonly expression: NodeRecord;
  readonly weight: NodeRecord | undefined;
  readonly implicitOne: boolean;
  readonly work: NodeRecord | undefined;
  readonly badArgs: boolean;
  readonly optional: boolean;
}

export interface Locals {
  readonly receiver: string;
  readonly guarded: string;
  readonly permit: string;
}

type UseResult =
  | { readonly reason: string }
  | { readonly pending: true; readonly weight: number }
  | { readonly weight: number; readonly edits: readonly GateEdit[] };

export type Classified =
  | { readonly reason: string }
  | { readonly edits: readonly GateEdit[]; readonly pending: boolean };

function refused(expression: NodeRecord): Attempt {
  return {
    expression,
    weight: undefined,
    implicitOne: true,
    work: undefined,
    badArgs: true,
    optional: true,
  };
}

function attemptOf(
  expression: NodeRecord,
  weight: NodeRecord | undefined,
  implicitOne: boolean,
  work: NodeRecord | undefined,
  badArgs: boolean,
  optional: boolean,
): Attempt {
  return { expression, weight, implicitOne, work, badArgs, optional };
}

function memberOfReceiver(identifier: NodeRecord): NodeRecord | undefined {
  const { parent } = climbed(identifier);
  if (parent?.['type'] !== 'MemberExpression' || !isRecord(parent['object'])) return undefined;
  return unwrapParens(parent['object']) === identifier ? parent : undefined;
}

function calledMember(member: NodeRecord): NodeRecord | undefined {
  const call = parentOf(member);
  if (call?.['type'] !== 'CallExpression' || call['callee'] !== member) return undefined;
  return call;
}

function permitAttempt(call: NodeRecord, optional: boolean): Attempt {
  const work = onlyArgument(call);
  return attemptOf(call, undefined, true, work, work === undefined, optional);
}

function permitsAttempt(call: NodeRecord, optional: boolean): Attempt {
  const outer = parentOf(call);
  if (outer?.['type'] !== 'CallExpression' || outer['callee'] !== call) return refused(call);
  const args = nodesOf(call['arguments']);
  const work = onlyArgument(outer);
  return attemptOf(
    outer,
    args.length === 1 ? args[0] : undefined,
    false,
    work,
    args.length !== 1 || work === undefined,
    optional || isOptional(outer),
  );
}

function instanceAttempt(identifier: NodeRecord): Attempt | undefined {
  const member = memberOfReceiver(identifier);
  if (member === undefined) return undefined;
  const name = literalMethod(member);
  if (name !== 'withPermit' && name !== 'withPermits') return undefined;
  const call = calledMember(member);
  if (call === undefined) return refused(member);
  const optional = isOptional(member) || isOptional(call);
  return name === 'withPermit' ? permitAttempt(call, optional) : permitsAttempt(call, optional);
}

function argumentOf(
  identifier: NodeRecord,
): { readonly call: NodeRecord; readonly index: number } | undefined {
  const placed = climbed(identifier);
  if (placed.parent?.['type'] !== 'CallExpression') return undefined;
  const index = nodesOf(placed.parent['arguments']).findIndex(
    (argument) => argument === placed.node,
  );
  return index < 0 ? undefined : { call: placed.parent, index };
}

function modulePermit(
  call: NodeRecord,
  args: readonly NodeRecord[],
  spread: boolean,
  optional: boolean,
): Attempt {
  return attemptOf(
    call,
    undefined,
    true,
    args.length === 2 ? args[1] : undefined,
    args.length !== 2 || spread,
    optional,
  );
}

function moduleDirect(
  call: NodeRecord,
  args: readonly NodeRecord[],
  spread: boolean,
  optional: boolean,
): Attempt {
  return attemptOf(
    call,
    args[1],
    false,
    args.length === 3 ? args[2] : undefined,
    args.length !== 3 || spread,
    optional,
  );
}

function moduleCurried(
  call: NodeRecord,
  args: readonly NodeRecord[],
  spread: boolean,
  optional: boolean,
): Attempt {
  const outer = parentOf(call);
  if (outer?.['type'] !== 'CallExpression' || outer['callee'] !== call) return refused(call);
  const work = onlyArgument(outer);
  return attemptOf(
    outer,
    args.length === 2 ? args[1] : undefined,
    false,
    work,
    args.length !== 2 || work === undefined || spread,
    optional || isOptional(outer),
  );
}

function moduleAttempt(env: GateEnv, identifier: NodeRecord): Attempt | undefined {
  const placed = argumentOf(identifier);
  if (placed === undefined) return undefined;
  if (placed.index !== 0) return undefined;
  const key = fullKey(env, placed.call);
  if (!GUARDS.has(key ?? '')) return undefined;
  const args = nodesOf(placed.call['arguments']);
  const spread = args.some((argument) => argument['type'] === 'SpreadElement');
  const optional = isOptional(placed.call);
  if (key === 'Semaphore.withPermit') return modulePermit(placed.call, args, spread, optional);
  if (args.length >= 3) return moduleDirect(placed.call, args, spread, optional);
  return moduleCurried(placed.call, args, spread, optional);
}

function isGuardCallee(callee: unknown): boolean {
  if (!isRecord(callee)) return false;
  const node = callee['type'] === 'CallExpression' ? callee['callee'] : callee;
  if (!isRecord(node) || node['type'] !== 'MemberExpression') return false;
  const member = literalMethod(node);
  return member === 'withPermit' || member === 'withPermits';
}

function containsGuard(node: NodeRecord): boolean {
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) continue;
    if (current['type'] === 'CallExpression' && isGuardCallee(current['callee'])) return true;
    for (const child of childNodes(current)) stack.push(child);
  }
  return false;
}

function continues(awaited: NodeRecord): boolean {
  const type = parentOf(awaited)?.['type'];
  return (
    type === 'CallExpression' || type === 'MemberExpression' || type === 'TaggedTemplateExpression'
  );
}

function countedWeight(
  env: GateEnv,
  attempt: Attempt,
): { readonly text: string | undefined; readonly value: number } | undefined {
  if (attempt.implicitOne) return { text: undefined, value: 1 };
  return positiveLiteral(env, attempt.weight);
}

function acceptedWork(
  env: GateEnv,
  attempt: Attempt,
): { readonly reason: string } | { readonly work: string } {
  if (attempt.badArgs || attempt.work === undefined) return { reason: WORK };
  const work = plainName(attempt.work);
  if (work === undefined) return { reason: WORK };
  if (isRewritten(env, unwrapParens(attempt.work))) return { reason: REASSIGNED };
  return { work };
}

function pendingYield(env: GateEnv, attempt: Attempt, weight: number): UseResult | undefined {
  if (delegatedYield(attempt.expression) === undefined) return undefined;
  return hidesSignal(env, attempt.expression) ? { reason: NOT_SIGNAL } : { pending: true, weight };
}

function acquireText(names: Locals, work: string, options: string): string {
  const held = `const ${names.guarded} = ${work}`;
  const permit = `using ${names.permit} = await ${names.receiver}.acquire({ ${options} })`;
  return `await (async () => { ${held}; ${permit}; return await use(${names.guarded}); })()`;
}

function useEdits(
  env: GateEnv,
  attempt: Attempt,
  counted: { readonly text: string | undefined; readonly value: number },
  names: Locals,
  work: string,
): UseResult {
  const wrapped = awaitedUseOf(env, attempt.expression);
  if (wrapped === undefined || continues(wrapped.awaited)) return { reason: OUTSIDE };
  const signal = signalEdit(env, wrapped, names.receiver);
  if ('reason' in signal) return { reason: signal.reason };
  const property = signal.name === 'signal' ? 'signal' : `signal: ${signal.name}`;
  const options = counted.text === undefined ? property : `permits: ${counted.text}, ${property}`;
  const edit = {
    range: wrapped.range,
    text: preserveComments(env, wrapped.range, acquireText(names, work, options)),
  };
  const edits = signal.edit === undefined ? [edit] : [edit, signal.edit];
  return { weight: counted.value, edits };
}

function validateUse(env: GateEnv, attempt: Attempt, capacity: number, names: Locals): UseResult {
  if (attempt.optional) return { reason: OUTSIDE };
  if (attempt.work !== undefined && containsGuard(attempt.work)) return { reason: OUTSIDE };
  const counted = countedWeight(env, attempt);
  if (counted === undefined) return { reason: COUNT };
  const named = acceptedWork(env, attempt);
  if ('reason' in named) return named;
  if (counted.value > capacity) return { reason: ABOVE };
  const pending = pendingYield(env, attempt, counted.value);
  if (pending !== undefined) return pending;
  return useEdits(env, attempt, counted, names, named.work);
}

function classifyUse(
  env: GateEnv,
  identifier: NodeRecord,
  capacity: number,
  names: Locals,
): UseResult {
  const attempt = instanceAttempt(identifier) ?? moduleAttempt(env, identifier);
  return attempt === undefined ? { reason: OUTSIDE } : validateUse(env, attempt, capacity, names);
}

function laterReferences(
  held: MakerHolder,
): readonly { readonly identifier: NodeRecord; readonly write: boolean }[] {
  const [start, end] = rangeOf(held.id);
  return held.variable.references
    .flatMap((reference) => {
      const identifier = reference.identifier;
      if (!isRecord(identifier)) return [];
      const [from, to] = rangeOf(identifier);
      if (from === start && to === end) return [];
      return [{ identifier, write: reference.isWrite() }];
    })
    .toSorted((left, right) => rangeOf(left.identifier)[0] - rangeOf(right.identifier)[0]);
}

export function classifyUses(
  env: GateEnv,
  held: MakerHolder,
  capacity: number,
  names: Locals,
): Classified {
  const edits: GateEdit[] = [];
  const weights: number[] = [];
  let pending = false;
  for (const reference of laterReferences(held)) {
    if (reference.write) return { reason: OUTSIDE };
    const result = classifyUse(env, reference.identifier, capacity, names);
    if ('reason' in result) return result;
    weights.push(result.weight);
    if ('pending' in result) pending = true;
    else for (const edit of result.edits) addUniqueEdit(edits, edit);
  }
  if (weights.some((weight) => weight !== weights[0])) return { reason: MIXED };
  return { edits, pending };
}

export function referencesGuard(env: GateEnv, held: MakerHolder): boolean {
  return held.variable.references.some((reference) => {
    const identifier = reference.identifier;
    return (
      isRecord(identifier) &&
      (instanceAttempt(identifier) !== undefined || moduleAttempt(env, identifier) !== undefined)
    );
  });
}

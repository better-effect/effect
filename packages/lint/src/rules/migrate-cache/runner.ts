import { asNode, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { programOf } from './hoist.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/**
 * What an Effect or runtime runner around a construction means for the rewrite (T-1394, T-1398): drop it and write the
 * memo in place of `replaced`, or report a fallback because the code reads something other than the cache.
 */
export type RunnerSite =
  | { readonly kind: 'drop'; readonly replaced: NodeRecord }
  | { readonly kind: 'fallback' };

/** Effect members that run an effect; a construction they receive yields the cache, an `Exit`, a promise or a fiber. */
const EFFECT_RUNNERS: ReadonlySet<string> = new Set([
  'runSync',
  'runPromise',
  'runSyncExit',
  'runPromiseExit',
  'runFork',
  'runCallback',
]);

const FALLBACK: RunnerSite = Object.freeze({ kind: 'fallback' });

/**
 * A runner call around a construction: the call, the runner member, whether the construction is its only operand, and
 * whether the runner is known to yield only the cache (an Effect runner, or a runtime declared in the file).
 */
interface RunnerCall {
  readonly call: NodeRecord;
  readonly member: string;
  readonly alone: boolean;
  readonly known: boolean;
}

/** A runner member and whether its receiver is known to be an Effect module or a runtime built in the file. */
interface RunnerName {
  readonly member: string;
  readonly known: boolean;
}

/** True when `init` is `ManagedRuntime.make(...)` (any import spelling). */
function isRuntimeMake(init: unknown, bindings: Bindings): boolean {
  if (!isRecord(init) || init['type'] !== 'CallExpression' || !isRecord(init['callee'])) {
    return false;
  }
  const make = resolveEffectMember(asNode(init['callee']), bindings);
  return make?.module === 'ManagedRuntime' && make.member === 'make';
}

/**
 * True when `receiver` names the one variable of the file declared as `ManagedRuntime.make(...)`. A runtime from another
 * file, a parameter, a property or a call result cannot be told from any other object, and a second declaration of the
 * name may shadow the first, so they are not known.
 */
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

/** The member of `callee` (`rt.runSync`) when it is a runner method of an object other than an Effect module. */
function receiverRunner(callee: NodeRecord, bindings: Bindings): RunnerName | undefined {
  const property = callee['property'];
  const object = callee['object'];
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  if (!isRecord(property) || !isRecord(object)) return undefined;
  const name = property['name'];
  if (typeof name !== 'string' || !EFFECT_RUNNERS.has(name)) return undefined;
  return { member: name, known: isFileRuntime(object, bindings) };
}

/**
 * The runner `node` names: an Effect member (`Effect.runSync`, an alias, a named import) or a method of a runtime
 * (`rt.runSync`); undefined for anything else.
 */
function runnerMember(node: unknown, bindings: Bindings): RunnerName | undefined {
  if (!isRecord(node)) return undefined;
  const member = resolveEffectMember(asNode(node), bindings);
  if (member === undefined) return receiverRunner(node, bindings);
  return member.module === 'Effect' && EFFECT_RUNNERS.has(member.member)
    ? { member: member.member, known: true }
    : undefined;
}

/** `Runner(construction, ...)`: the construction as an argument of an Effect runner. */
function directRunner(construction: NodeRecord, bindings: Bindings): RunnerCall | undefined {
  const call = parentOf(construction);
  if (call?.['type'] !== 'CallExpression') return undefined;
  const args = call['arguments'] as readonly NodeRecord[];
  const member = args.includes(construction) ? runnerMember(call['callee'], bindings) : undefined;
  return member === undefined ? undefined : { call, ...member, alone: args.length === 1 };
}

/** The `.pipe` member access whose object is `construction`, or undefined. */
export function pipeAccessOf(construction: NodeRecord): NodeRecord | undefined {
  const access = parentOf(construction);
  if (access?.['type'] !== 'MemberExpression') return undefined;
  const property = access['property'];
  const named = access['computed'] !== true && isRecord(property) && property['name'] === 'pipe';
  return named && access['object'] === construction ? access : undefined;
}

/** `construction.pipe(Runner)`: the pipe method with an Effect runner as its only step. */
function pipedRunner(construction: NodeRecord, bindings: Bindings): RunnerCall | undefined {
  const access = pipeAccessOf(construction);
  const call = access === undefined ? undefined : parentOf(access);
  if (call === undefined || call['callee'] !== access) return undefined;
  const args = call['arguments'] as readonly NodeRecord[];
  const member = args.length === 1 ? runnerMember(args[0], bindings) : undefined;
  return member === undefined ? undefined : { call, ...member, alone: true };
}

/** The `await` whose operand is `call`, or undefined. */
function awaitOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  return parent?.['type'] === 'AwaitExpression' && parent['argument'] === call ? parent : undefined;
}

/**
 * The runner `construction` is handed to, as a rewrite site: `Effect.runSync(C)` is replaced whole, and so is
 * `await Effect.runPromise(C)` (the cache is the only thing either yields), also when spelled `C.pipe(Effect.runSync)`.
 * The same holds for `rt.runSync(C)` / `await rt.runPromise(C)` of a runtime the file declares as `ManagedRuntime.make(...)`
 * (T-1398): `memo` takes its lookup's dependencies at each read, so the runtime's layers never reach a construction. Any
 * other runner shape (an `Exit`, a promise that is not awaited, a fiber, run options) and a runner method of an object
 * that is not known to be a runtime are a fallback. Undefined when no runner receives the construction.
 */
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

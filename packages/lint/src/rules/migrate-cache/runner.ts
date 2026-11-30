import { asNode, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/**
 * What an Effect runner around a construction means for the rewrite (T-1394): drop it and write the memo in place of
 * `replaced`, or report a fallback because the code reads something other than the cache.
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

const FALLBACK: RunnerSite = { kind: 'fallback' };

/** A runner call around a construction: the call, the runner member, and whether the construction is its only operand. */
interface RunnerCall {
  readonly call: NodeRecord;
  readonly member: string;
  readonly alone: boolean;
}

/** The Effect runner member `node` names (`Effect.runSync`, an alias, a named import); undefined for anything else. */
function runnerMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node)) return undefined;
  const member = resolveEffectMember(asNode(node), bindings);
  return member?.module === 'Effect' && EFFECT_RUNNERS.has(member.member)
    ? member.member
    : undefined;
}

/** `Runner(construction, ...)`: the construction as an argument of an Effect runner. */
function directRunner(construction: NodeRecord, bindings: Bindings): RunnerCall | undefined {
  const call = parentOf(construction);
  if (call?.['type'] !== 'CallExpression') return undefined;
  const args = call['arguments'] as readonly NodeRecord[];
  const member = args.includes(construction) ? runnerMember(call['callee'], bindings) : undefined;
  return member === undefined ? undefined : { call, member, alone: args.length === 1 };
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
  return member === undefined ? undefined : { call, member, alone: true };
}

/** The `await` whose operand is `call`, or undefined. */
function awaitOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  return parent?.['type'] === 'AwaitExpression' && parent['argument'] === call ? parent : undefined;
}

/**
 * The Effect runner `construction` is handed to, as a rewrite site: `Effect.runSync(C)` is replaced whole, and so is
 * `await Effect.runPromise(C)` (the cache is the only thing either yields), also when spelled `C.pipe(Effect.runSync)`.
 * Any other runner shape (an `Exit`, a promise that is not awaited, a fiber, run options) is a fallback. Undefined when
 * no Effect runner receives the construction.
 */
export function effectRunnerOf(
  construction: NodeRecord,
  bindings: Bindings,
): RunnerSite | undefined {
  const runner = directRunner(construction, bindings) ?? pipedRunner(construction, bindings);
  if (runner === undefined) return undefined;
  if (!runner.alone) return FALLBACK;
  if (runner.member === 'runSync') return { kind: 'drop', replaced: runner.call };
  const awaited = runner.member === 'runPromise' ? awaitOf(runner.call) : undefined;
  return awaited === undefined ? FALLBACK : { kind: 'drop', replaced: awaited };
}

import { isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { programOf } from './hoist.ts';
import { effectRunnerOf } from './runner.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const memoNames = new WeakMap<object, ReadonlySet<string>>();

/** The name a declarator binds when it binds a plain identifier. */
function declaredName(declarator: NodeRecord): string | undefined {
  const id = declarator['id'];
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

/** The name `construction` is bound to when a dropped runner around it is the whole initializer (`const c = Effect.runSync(C)`). */
function runnerBoundName(construction: NodeRecord, bindings: Bindings): string | undefined {
  const used = effectMemberOf(construction['callee'], bindings);
  if (!isMember(used, 'Cache', 'make') && !isMember(used, 'Cache', 'makeWith')) return undefined;
  const runner = effectRunnerOf(construction, bindings);
  if (runner?.kind !== 'drop') return undefined;
  const holder = parentOf(runner.replaced);
  return holder?.['type'] === 'VariableDeclarator' && holder['init'] === runner.replaced
    ? declaredName(holder)
    : undefined;
}

/** The name of `const <name> = memo(...)`, the memoised function migrate-cache writes. */
function memoBoundName(declarator: NodeRecord): string | undefined {
  const init = declarator['init'];
  const callee = isRecord(init) && init['type'] === 'CallExpression' ? init['callee'] : undefined;
  const named = isRecord(callee) && callee['type'] === 'Identifier' ? callee['name'] : undefined;
  return isEmitted(named, 'memo') ? declaredName(declarator) : undefined;
}

/** The memo a node declares: a dropped runner around a construction, or a `memo(...)` call. */
function declaredMemo(node: NodeRecord, bindings: Bindings): string | undefined {
  if (node['type'] === 'CallExpression') return runnerBoundName(node, bindings);
  return node['type'] === 'VariableDeclarator' ? memoBoundName(node) : undefined;
}

/**
 * Names the program declares exactly once as a memoised function (T-1394, T-1398, T-1400): `const name = memo(...)`, or
 * `const name = <runner around Cache.make(...)>` where migrate-cache drops the runner and writes that `memo(...)`. A
 * name declared a second time may stand for something else, so it is left out.
 */
function memoNamesOf(program: NodeRecord, bindings: Bindings): ReadonlySet<string> {
  const cached = memoNames.get(program);
  if (cached !== undefined) return cached;
  const all = descendantsOf(program);
  const declared = all.flatMap((node) =>
    node['type'] === 'VariableDeclarator' ? [declaredName(node)] : [],
  );
  const names = new Set<string>();
  for (const node of all) {
    const name = declaredMemo(node, bindings);
    if (name !== undefined && declared.filter((other) => other === name).length === 1) {
      names.add(name);
    }
  }
  memoNames.set(program, names);
  return names;
}

/** The memo `node` (an identifier) names, or undefined when it names anything else. */
function memoNamed(node: unknown, call: NodeRecord, bindings: Bindings): string | undefined {
  const program = programOf(call);
  if (!isRecord(node) || node['type'] !== 'Identifier' || program === undefined) return undefined;
  const name = String(node['name']);
  return memoNamesOf(program, bindings).has(name) ? name : undefined;
}

/** The memo `Cache.get(<memo>, key)` reads (see `memoNamesOf`), or undefined for any other call. */
export function cacheGetMemoOf(call: NodeRecord, bindings: Bindings): string | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const isGet = isMember(effectMemberOf(call['callee'], bindings), 'Cache', 'get');
  return isGet && args.length === 2 ? memoNamed(args[0], call, bindings) : undefined;
}

/** The memo `<memo>(key)` calls (see `memoNamesOf`), or undefined for any other call. */
export function memoCallOf(call: NodeRecord, bindings: Bindings): string | undefined {
  return memoNamed(call['callee'], call, bindings);
}

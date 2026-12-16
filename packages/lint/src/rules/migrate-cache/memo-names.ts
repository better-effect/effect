import { isRecord, parentOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { programOf } from './hoist.ts';
import { effectRunnerOf } from './runner.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function declaredName(declarator: NodeRecord): string | undefined {
  const id = declarator['id'];
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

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

function memoBoundName(declarator: NodeRecord): string | undefined {
  const init = declarator['init'];
  const callee = isRecord(init) && init['type'] === 'CallExpression' ? init['callee'] : undefined;
  const named = isRecord(callee) && callee['type'] === 'Identifier' ? callee['name'] : undefined;
  return isEmitted(named, 'memo') ? declaredName(declarator) : undefined;
}

function declaredMemo(node: NodeRecord, bindings: Bindings): string | undefined {
  if (node['type'] === 'CallExpression') return runnerBoundName(node, bindings);
  return node['type'] === 'VariableDeclarator' ? memoBoundName(node) : undefined;
}

function memoNamesOf(program: NodeRecord, bindings: Bindings): ReadonlySet<string> {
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
  return names;
}

function memoNamed(node: unknown, call: NodeRecord, bindings: Bindings): string | undefined {
  const program = programOf(call);
  if (!isRecord(node) || node['type'] !== 'Identifier' || program === undefined) return undefined;
  const name = String(node['name']);
  return memoNamesOf(program, bindings).has(name) ? name : undefined;
}

export function cacheGetMemoOf(call: NodeRecord, bindings: Bindings): string | undefined {
  const args = nodesOf(call['arguments']);
  const isGet = isMember(effectMemberOf(call['callee'], bindings), 'Cache', 'get');
  return isGet && args.length === 2 ? memoNamed(args[0], call, bindings) : undefined;
}

export function memoCallOf(call: NodeRecord, bindings: Bindings): string | undefined {
  return memoNamed(call['callee'], call, bindings);
}

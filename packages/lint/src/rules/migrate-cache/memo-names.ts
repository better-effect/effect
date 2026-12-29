import { isRecord, parentOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { effectRunnerOf } from './runner.ts';
import type { RunnerFile } from './runner.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function declaredName(declarator: NodeRecord): string | undefined {
  const id = declarator['id'];
  return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
}

function runnerBoundName(construction: NodeRecord, file: RunnerFile): string | undefined {
  const used = effectMemberOf(construction['callee'], file.bindings);
  if (!isMember(used, 'Cache', 'make') && !isMember(used, 'Cache', 'makeWith')) return undefined;
  const runner = effectRunnerOf(construction, file);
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

function declaredMemo(node: NodeRecord, file: RunnerFile): string | undefined {
  if (node['type'] === 'CallExpression') return runnerBoundName(node, file);
  return node['type'] === 'VariableDeclarator' ? memoBoundName(node) : undefined;
}

export type MemoNames = () => ReadonlySet<string>;

function scanMemoNames(program: NodeRecord, file: RunnerFile): ReadonlySet<string> {
  const declared = new Map<string, number>();
  const memos = new Set<string>();
  for (const node of descendantsOf(program)) {
    const bound = node['type'] === 'VariableDeclarator' ? declaredName(node) : undefined;
    if (bound !== undefined) declared.set(bound, (declared.get(bound) ?? 0) + 1);
    const memo = declaredMemo(node, file);
    if (memo !== undefined) memos.add(memo);
  }
  return new Set([...memos].filter((name) => declared.get(name) === 1));
}

export function memoNamesOnce(program: NodeRecord, file: RunnerFile): MemoNames {
  let names: ReadonlySet<string> | undefined;
  return () => {
    names ??= scanMemoNames(program, file);
    return names;
  };
}

function memoNamed(node: unknown, memoNames: MemoNames): string | undefined {
  if (!isRecord(node) || node['type'] !== 'Identifier') return undefined;
  const name = String(node['name']);
  return memoNames().has(name) ? name : undefined;
}

export function cacheGetMemoOf(
  call: NodeRecord,
  bindings: Bindings,
  memoNames: MemoNames,
): string | undefined {
  const args = nodesOf(call['arguments']);
  const isGet = isMember(effectMemberOf(call['callee'], bindings), 'Cache', 'get');
  return isGet && args.length === 2 ? memoNamed(args[0], memoNames) : undefined;
}

export function memoCallOf(call: NodeRecord, memoNames: MemoNames): string | undefined {
  return memoNamed(call['callee'], memoNames);
}

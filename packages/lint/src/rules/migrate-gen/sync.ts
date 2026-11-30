import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { collect, entityPath, nameOf, positionOk, topYields } from './body.ts';
import type { BodyEnv } from './body.ts';
import type { GenSite } from './site.ts';

/** How a sync-provable `yield*` operand is rewritten. */
type LeafKind = 'throw' | 'value' | 'sync' | 'call';

interface Candidate {
  readonly call: NodeRecord;
  readonly site: GenSite;
  readonly id: NodeRecord;
  readonly refs: readonly NodeRecord[];
  /** Candidates this body calls by `yield*`, by candidate index. */
  readonly callees: Set<number>;
}

/** Reads the identifiers that refer to the variable declared by a declarator. */
export type ReferencesOf = (declarator: NodeRecord) => readonly NodeRecord[];

function args(node: NodeRecord): readonly NodeRecord[] {
  return Array.isArray(node['arguments']) ? (node['arguments'] as readonly NodeRecord[]) : [];
}

function containsYield(node: NodeRecord): boolean {
  if (node['type'] === 'YieldExpression') return true;
  return childNodes(node).some(containsYield);
}

function effectMember(call: NodeRecord, env: BodyEnv): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  const used = resolveEffectMember(asNode(callee), env.bindings);
  return used?.module === 'Effect' ? used.member : undefined;
}

function isThrowPosition(y: NodeRecord): boolean {
  const parent = parentOf(y);
  return parent?.['type'] === 'ReturnStatement' || parent?.['type'] === 'ExpressionStatement';
}

/** Classifies one `yield*` of a candidate body; `calleeIndex` is set for a call of another candidate. */
function classify(
  y: NodeRecord,
  env: BodyEnv,
  candidates: readonly Candidate[],
): { kind: LeafKind; calleeIndex?: number } | undefined {
  const operand = y['argument'];
  if (!isRecord(operand) || containsYield(operand)) return undefined;
  if (operand['type'] === 'NewExpression') {
    return isThrowPosition(y) && entityPath(operand['callee']) !== undefined
      ? { kind: 'throw' }
      : undefined;
  }
  if (operand['type'] !== 'CallExpression') return undefined;
  const callee = operand['callee'];
  const member = effectMember(operand, env);
  const [first] = args(operand);
  if (member === 'fail' && args(operand).length === 1 && first?.['type'] === 'NewExpression') {
    return isThrowPosition(y) && entityPath(first['callee']) !== undefined
      ? { kind: 'throw' }
      : undefined;
  }
  if (!positionOk(y)) return undefined;
  if (member === 'succeed' && args(operand).length === 1) return { kind: 'value' };
  if (member === 'sync' && args(operand).length === 1) return { kind: 'sync' };
  const calleeIndex = candidates.findIndex((candidate) =>
    candidate.refs.includes(callee as NodeRecord),
  );
  return calleeIndex >= 0 ? { kind: 'call', calleeIndex } : undefined;
}

function isRunSyncOperand(ref: NodeRecord, env: BodyEnv): boolean {
  const call = parentOf(ref);
  if (call === undefined || call['type'] !== 'CallExpression' || call['callee'] !== ref) {
    return false;
  }
  const runner = parentOf(call);
  return (
    runner !== undefined &&
    runner['type'] === 'CallExpression' &&
    args(runner)[0] === call &&
    effectMember(runner, env) === 'runSync'
  );
}

function contains(outer: NodeRecord, inner: NodeRecord): boolean {
  const [start, end] = rangeOf(outer);
  const [innerStart, innerEnd] = rangeOf(inner);
  return start <= innerStart && innerEnd <= end;
}

function collectCandidates(
  program: NodeRecord,
  env: BodyEnv,
  referencesOf: ReferencesOf,
): Candidate[] {
  const found: Candidate[] = [];
  const stack: NodeRecord[] = [program];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    stack.push(...childNodes(current));
    const init = current['init'];
    if (current['type'] !== 'VariableDeclarator' || !isRecord(init)) continue;
    if (nameOf(current['id']) === undefined) continue;
    const looked = env.lookup(init);
    if (looked.kind !== 'site' || looked.site.kind !== 'fn') continue;
    const id = current['id'] as NodeRecord;
    found.push({
      call: init,
      site: looked.site,
      id,
      refs: referencesOf(current).filter((ref) => ref !== id),
      callees: new Set(),
    });
  }
  return found.sort((a, b) => rangeOf(a.call)[0] - rangeOf(b.call)[0]);
}

function bodyOk(candidate: Candidate, all: readonly Candidate[], env: BodyEnv): boolean {
  const issues = collect(candidate.site, env);
  if (issues.issues.length > 0 || issues.pending) return false;
  for (const y of topYields(candidate.site.fn['body'] as NodeRecord)) {
    const leaf = classify(y, env, all);
    if (leaf === undefined) return false;
    if (leaf.calleeIndex !== undefined) candidate.callees.add(leaf.calleeIndex);
  }
  return true;
}

/** Candidates whose references are all sync runner operands or `yield*` calls inside another kept candidate. */
function provenSet(all: readonly Candidate[], env: BodyEnv): ReadonlySet<number> {
  const kept = new Set<number>();
  all.forEach((candidate, index) => {
    if (bodyOk(candidate, all, env)) kept.add(index);
  });
  const refValid = (ref: NodeRecord): boolean => {
    if (isRunSyncOperand(ref, env)) return true;
    const call = parentOf(ref);
    const delegate = call === undefined ? undefined : parentOf(call);
    if (call === undefined || delegate?.['type'] !== 'YieldExpression') return false;
    const target = all.indexOf(findByRef(all, ref));
    return [...kept].some((index) => {
      const owner = all[index];
      return owner !== undefined && contains(owner.site.fn, delegate) && owner.callees.has(target);
    });
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const index of kept) {
      const candidate = all[index];
      if (candidate === undefined) continue;
      if (candidate.refs.length === 0 || !candidate.refs.every(refValid)) {
        kept.delete(index);
        changed = true;
      }
    }
  }
  const reachable = new Set<number>();
  const visit = (index: number): void => {
    if (reachable.has(index) || !kept.has(index)) return;
    reachable.add(index);
    for (const callee of all[index]?.callees ?? []) visit(callee);
  };
  for (const index of kept) {
    if (all[index]?.refs.some((ref) => isRunSyncOperand(ref, env)) === true) visit(index);
  }
  return reachable;
}

function findByRef(all: readonly Candidate[], ref: NodeRecord): Candidate {
  const found = all.find((candidate) => candidate.refs.includes(ref));
  if (found === undefined) throw new Error('reference of an unknown candidate');
  return found;
}

function wrapValue(node: NodeRecord, text: string): string {
  const type = String(node['type']);
  return type === 'SequenceExpression' || type === 'AssignmentExpression' ? `(${text})` : text;
}

function leafText(y: NodeRecord, kind: LeafKind, source: SourceCode): Edit {
  const operand = y['argument'] as NodeRecord;
  const text = (node: NodeRecord): string => source.getText(asNode(node));
  const parent = parentOf(y);
  const [first] = args(operand);
  if (kind === 'throw') {
    const thrown = operand['type'] === 'NewExpression' ? operand : (first as NodeRecord);
    const start = parent?.['type'] === 'ReturnStatement' ? rangeOf(parent)[0] : rangeOf(y)[0];
    return { range: [start, rangeOf(y)[1]], text: `throw ${text(thrown)}` };
  }
  if (kind === 'call') return { range: rangeOf(y), text: text(operand) };
  const value = first as NodeRecord;
  if (kind === 'value') return { range: rangeOf(y), text: wrapValue(value, text(value)) };
  const body =
    value['type'] === 'ArrowFunctionExpression' &&
    Array.isArray(value['params']) &&
    value['params'].length === 0
      ? (value['body'] as NodeRecord)
      : undefined;
  if (body !== undefined && body['type'] !== 'BlockStatement') {
    const type = String(body['type']);
    const needsParens = type === 'SequenceExpression' || type === 'ObjectExpression';
    return { range: rangeOf(y), text: needsParens ? `(${text(body)})` : text(body) };
  }
  const callee = value['type'] === 'Identifier' || value['type'] === 'MemberExpression';
  return { range: rangeOf(y), text: callee ? `${text(value)}()` : `(${text(value)})()` };
}

function paramsText(source: SourceCode, fn: NodeRecord): string {
  const params = fn['params'] as readonly NodeRecord[];
  const first = params[0];
  const last = params[params.length - 1];
  if (first === undefined || last === undefined) return '()';
  return `(${source.text.slice(rangeOf(first)[0], rangeOf(last)[1])})`;
}

/**
 * Plain-function text of every sync-proven generator of a program, keyed by its `Effect.fn` call: a const-bound
 * `Effect.fn` generator whose references are all sync runner operands or `yield*` calls inside another such
 * generator, and whose body yields only sync leaves (succeed, sync, fail or a new tagged error, such calls).
 */
export function syncFunctions(
  program: NodeRecord,
  env: BodyEnv,
  referencesOf: ReferencesOf,
): ReadonlyMap<NodeRecord, string> {
  const all = collectCandidates(program, env, referencesOf);
  const proven = provenSet(all, env);
  const texts = new Map<NodeRecord, string>();
  for (const index of proven) {
    const candidate = all[index];
    if (candidate === undefined) continue;
    const body = candidate.site.fn['body'] as NodeRecord;
    const edits = topYields(body).map((y) => {
      const leaf = classify(y, env, all);
      return leafText(y, leaf?.kind ?? 'call', env.sourceCode);
    });
    const text = applyEdits(env.sourceCode, rangeOf(body), edits);
    texts.set(candidate.call, `${paramsText(env.sourceCode, candidate.site.fn)} => ${text}`);
  }
  return texts;
}

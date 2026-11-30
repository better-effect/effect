import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf } from '../../kit/call-shapes.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { calledText, collect, entityPath, nameOf, positionOk, topYields } from './body.ts';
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
  const used = effectMemberOf(call['callee'], env.bindings);
  return used?.module === 'Effect' ? used.member : undefined;
}

function isThrowPosition(y: NodeRecord): boolean {
  const parent = parentOf(y);
  return parent?.['type'] === 'ReturnStatement' || parent?.['type'] === 'ExpressionStatement';
}

/** How one `yield*` of a candidate body is rewritten; `calleeIndex` is set for a call of another candidate. */
interface Leaf {
  readonly kind: LeafKind;
  readonly calleeIndex?: number;
}

/** Leaf kinds of single-argument Effect constructors whose value is computed in place. */
const VALUE_LEAVES: ReadonlyMap<string, LeafKind> = new Map<string, LeafKind>([
  ['succeed', 'value'],
  ['sync', 'sync'],
]);

/** The constructed class of a failure operand: `new X()` or `Effect.fail(new X())`, else undefined. */
function failureClass(operand: NodeRecord, env: BodyEnv): { readonly klass: unknown } | undefined {
  if (operand['type'] === 'NewExpression') return { klass: operand['callee'] };
  if (operand['type'] !== 'CallExpression' || effectMember(operand, env) !== 'fail')
    return undefined;
  const callArgs = args(operand);
  const [first] = callArgs;
  return callArgs.length === 1 && first?.['type'] === 'NewExpression'
    ? { klass: first['callee'] }
    : undefined;
}

/** A failure becomes a `throw` only where the yield is a statement or a return, and of a plain class path. */
function throwLeaf(y: NodeRecord, klass: unknown): Leaf | undefined {
  return isThrowPosition(y) && entityPath(klass) !== undefined ? { kind: 'throw' } : undefined;
}

function valueLeaf(operand: NodeRecord, env: BodyEnv): Leaf | undefined {
  const kind = VALUE_LEAVES.get(effectMember(operand, env) ?? '');
  return kind !== undefined && args(operand).length === 1 ? { kind } : undefined;
}

function callLeaf(operand: NodeRecord, candidates: readonly Candidate[]): Leaf | undefined {
  const callee = operand['callee'];
  const calleeIndex = candidates.findIndex((candidate) =>
    candidate.refs.includes(callee as NodeRecord),
  );
  return calleeIndex >= 0 ? { kind: 'call', calleeIndex } : undefined;
}

/** Classifies one `yield*` of a candidate body; `calleeIndex` is set for a call of another candidate. */
function classify(y: NodeRecord, env: BodyEnv, candidates: readonly Candidate[]): Leaf | undefined {
  const operand = y['argument'];
  if (!isRecord(operand) || containsYield(operand)) return undefined;
  const failure = failureClass(operand, env);
  if (failure !== undefined) return throwLeaf(y, failure.klass);
  if (operand['type'] !== 'CallExpression' || !positionOk(y)) return undefined;
  return valueLeaf(operand, env) ?? callLeaf(operand, candidates);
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

function sourceText(source: SourceCode, node: NodeRecord): string {
  return source.getText(asNode(node));
}

/** `() => expr`: the expression body, or undefined for any other function or value. */
function thunkExpression(value: NodeRecord): NodeRecord | undefined {
  const params = value['params'];
  if (
    value['type'] !== 'ArrowFunctionExpression' ||
    !Array.isArray(params) ||
    params.length !== 0
  ) {
    return undefined;
  }
  const body = value['body'] as NodeRecord;
  return body['type'] === 'BlockStatement' ? undefined : body;
}

/** In-place value of `Effect.sync(value)`: the body of an expression thunk, else the thunk called. */
function syncText(value: NodeRecord, source: SourceCode): string {
  const body = thunkExpression(value);
  if (body === undefined) return calledText(value, sourceText(source, value));
  const type = String(body['type']);
  const needsParens = type === 'SequenceExpression' || type === 'ObjectExpression';
  return needsParens ? `(${sourceText(source, body)})` : sourceText(source, body);
}

/** `throw <error>` in place of the yield (and of its `return`). */
function throwEdit(y: NodeRecord, operand: NodeRecord, source: SourceCode): Edit {
  const thrown = operand['type'] === 'NewExpression' ? operand : (args(operand)[0] as NodeRecord);
  const parent = parentOf(y);
  const start = parent?.['type'] === 'ReturnStatement' ? rangeOf(parent)[0] : rangeOf(y)[0];
  return { range: [start, rangeOf(y)[1]], text: `throw ${sourceText(source, thrown)}` };
}

type LeafEdit = (y: NodeRecord, operand: NodeRecord, source: SourceCode) => Edit;

const LEAF_EDITS: Readonly<Record<LeafKind, LeafEdit>> = {
  throw: throwEdit,
  call: (y, operand, source) => ({ range: rangeOf(y), text: sourceText(source, operand) }),
  value: (y, operand, source) => {
    const value = args(operand)[0] as NodeRecord;
    return { range: rangeOf(y), text: wrapValue(value, sourceText(source, value)) };
  },
  sync: (y, operand, source) => ({
    range: rangeOf(y),
    text: syncText(args(operand)[0] as NodeRecord, source),
  }),
};

function leafText(y: NodeRecord, kind: LeafKind, source: SourceCode): Edit {
  return LEAF_EDITS[kind](y, y['argument'] as NodeRecord, source);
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

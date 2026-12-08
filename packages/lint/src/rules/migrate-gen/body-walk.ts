import type { NodeRecord } from '../../kit/ast.ts';
import { childNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { BodyEnv } from './body-env.ts';
import type { FailureScope } from './failure.ts';
import type { GenSite } from './site.ts';
import { FUNCTIONS, inlinePositionOk, isYield } from './yield-shapes.ts';

export interface Collected {
  readonly issues: NodeRecord[];
  pending: boolean;
}

/** One walk over a generator body: the environment and what it found so far. */
interface BodyWalk {
  readonly env: BodyEnv;
  readonly found: Collected;
}

/** A `this` where it is still the generator's own, or a `yield` with no in-place rewrite. */
function isBlockingShape(
  node: NodeRecord,
  type: string,
  thisOk: boolean,
  scope: FailureScope,
): boolean {
  if (type === 'ThisExpression') return thisOk;
  return (
    type === 'YieldExpression' && (node['delegate'] !== true || !inlinePositionOk(node, scope))
  );
}

/** True when the walk stops at `call`: a manual shape, or an inner generator site (pending unless it is manual). */
function stopsAtCall(walk: BodyWalk, call: NodeRecord): boolean {
  const looked = walk.env.lookup(call);
  if (looked.kind === 'none') return false;
  if (looked.kind === 'site' && walk.env.analyze(call).kind !== 'manual') walk.found.pending = true;
  return true;
}

/** A nested generator blocks the rewrite; another nested function keeps `this` only when it is an arrow. */
function walkFunction(walk: BodyWalk, fn: NodeRecord, thisOk: boolean): void {
  if (fn['generator'] === true) {
    walk.found.issues.push(fn);
    return;
  }
  for (const child of childNodes(fn)) walkBody(walk, child, thisOk);
}

/**
 * A pipeline in a `yield*` operand is read only after the pipe rule has unfolded it (T-1403): the call that stands in the
 * operand (`pipe(x, f)`, `x.pipe(f)`) has no query of its own, and the generic written from it would name `pipe`.
 * One the pipe rule unfolds anywhere in the operand (not inside a callback) makes the generator pending; one it leaves
 * to the user, when it is the operand itself, has no rewrite.
 */
function walkOperand(walk: BodyWalk, node: NodeRecord, operand: NodeRecord): void {
  if (FUNCTIONS.has(String(node['type']))) return;
  if (node['type'] === 'CallExpression') {
    const use = walk.env.pipeUse(node);
    if (use === 'auto') walk.found.pending = true;
    else if (use === 'manual' && node === operand) walk.found.issues.push(node);
  }
  for (const child of childNodes(node)) walkOperand(walk, child, operand);
}

/** The operand of a `yield*`; undefined for any other node. */
function delegatedOperand(node: NodeRecord): NodeRecord | undefined {
  const operand =
    node['type'] === 'YieldExpression' && node['delegate'] === true ? node['argument'] : undefined;
  return isRecord(operand) ? operand : undefined;
}

function walkBody(walk: BodyWalk, node: NodeRecord, thisOk: boolean): void {
  const type = String(node['type']);
  const operand = delegatedOperand(node);
  if (operand !== undefined) walkOperand(walk, operand, operand);
  if (FUNCTIONS.has(type)) {
    walkFunction(walk, node, type === 'ArrowFunctionExpression' && thisOk);
    return;
  }
  if (type === 'CallExpression' && stopsAtCall(walk, node)) return;
  if (isBlockingShape(node, type, thisOk, walk.env)) walk.found.issues.push(node);
  for (const child of childNodes(node)) walkBody(walk, child, thisOk);
}

/** Shapes inside a generator body that block the rewrite, and whether an inner generator is still pending. */
export function collect(site: GenSite, env: BodyEnv): Collected {
  const found: Collected = { issues: [], pending: false };
  walkBody({ env, found }, site.fn['body'] as NodeRecord, true);
  return found;
}

/** `yield` expressions of a body that are not inside a nested function, in source order. */
export function topYields(node: NodeRecord): NodeRecord[] {
  const out: NodeRecord[] = [];
  const walk = (current: NodeRecord): void => {
    for (const child of childNodes(current)) {
      if (FUNCTIONS.has(String(child['type']))) continue;
      if (isYield(child)) out.push(child);
      else walk(child);
    }
  };
  if (isYield(node)) out.push(node);
  else walk(node);
  return out.toSorted((leftNode, rightNode) => rangeOf(leftNode)[0] - rangeOf(rightNode)[0]);
}

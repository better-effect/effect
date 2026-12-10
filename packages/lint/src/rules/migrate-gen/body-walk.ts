import type { NodeRecord } from '../../kit/ast.ts';
import { childNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { BodyEnv } from './body-env.ts';
import type { FailureScope } from './failure.ts';
import type { GenSite } from './site.ts';
import { FUNCTIONS, inlinePositionOk, isYield } from './yield-shapes.ts';
import { childOf } from '../../kit/node-guards.ts';

export interface Collected {
  readonly issues: NodeRecord[];
  pending: boolean;
}

interface BodyWalk {
  readonly env: BodyEnv;
  readonly found: Collected;
}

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

function stopsAtCall(walk: BodyWalk, call: NodeRecord): boolean {
  const looked = walk.env.lookup(call);
  if (looked.kind === 'none') return false;
  if (looked.kind === 'site' && walk.env.analyze(call).kind !== 'manual') walk.found.pending = true;
  return true;
}

function walkFunction(walk: BodyWalk, fn: NodeRecord, thisOk: boolean): void {
  if (fn['generator'] === true) {
    walk.found.issues.push(fn);
    return;
  }
  for (const child of childNodes(fn)) walkBody(walk, child, thisOk);
}

function walkOperand(walk: BodyWalk, node: NodeRecord, operand: NodeRecord): void {
  if (FUNCTIONS.has(String(node['type']))) return;
  if (node['type'] === 'CallExpression') {
    const use = walk.env.pipeUse(node);
    if (use === 'auto') walk.found.pending = true;
    else if (use === 'manual' && node === operand) walk.found.issues.push(node);
  }
  for (const child of childNodes(node)) walkOperand(walk, child, operand);
}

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

export function collect(site: GenSite, env: BodyEnv): Collected {
  const found: Collected = { issues: [], pending: false };
  const body = childOf(site.fn, 'body');
  if (body === undefined) {
    found.issues.push(site.fn);
    return found;
  }
  walkBody({ env, found }, body, true);
  return found;
}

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

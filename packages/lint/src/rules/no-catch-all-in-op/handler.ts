import { childNodes, isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isContextCallee } from '../../kit/core-ops.ts';
import type { OpContextAccess } from '../../kit/core-ops.ts';
import { listOf } from '../../kit/node-guards.ts';

function isFailCall(node: unknown, access: OpContextAccess): boolean {
  return (
    isRecord(node) &&
    node['type'] === 'CallExpression' &&
    isContextCallee(node['callee'], access, 'fail')
  );
}

export function endsWithReturnedFail(block: unknown, access: OpContextAccess): boolean {
  if (!isRecord(block) || !Array.isArray(block['body'])) return false;
  const body = listOf(block['body']);
  const last = body[body.length - 1];
  return (
    isRecord(last) && last['type'] === 'ReturnStatement' && isFailCall(last['argument'], access)
  );
}

export function bodyYieldsFail(body: unknown, access: OpContextAccess): boolean {
  if (!isRecord(body)) return false;
  return body['type'] === 'BlockStatement'
    ? endsWithReturnedFail(body, access)
    : isFailCall(body, access);
}

function mentions(node: unknown, name: string): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'Identifier' && node['name'] === name) return true;
  return childNodes(node).some((child) => mentions(child, name));
}

function testsOf(node: NodeRecord): readonly unknown[] {
  switch (node['type']) {
    case 'IfStatement':
    case 'ConditionalExpression':
      return [node['test']];
    case 'SwitchStatement':
      return [
        node['discriminant'],
        ...(Array.isArray(node['cases'])
          ? nodesOf(node['cases']).map((clause) => clause['test'])
          : []),
      ];
    case 'LogicalExpression':
      return [node];
    case 'BinaryExpression':
      return node['operator'] === 'instanceof' ? [node] : [];
    default:
      return [];
  }
}

export function narrowsCaught(handler: unknown, caught: string | undefined): boolean {
  if (!isRecord(handler)) return false;
  if (handler['type'] === 'ThrowStatement') return true;
  if (caught !== undefined && testsOf(handler).some((test) => mentions(test, caught))) return true;
  return childNodes(handler).some((child) => narrowsCaught(child, caught));
}

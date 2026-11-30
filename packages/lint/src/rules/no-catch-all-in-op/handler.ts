import { childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { OpContextAccess } from '../../kit/core-ops.ts';

/** True when the callee is the op context `fail`: the destructured (maybe renamed) binding or `<ctx>.fail`. */
export function isFailCallee(callee: unknown, access: OpContextAccess): boolean {
  if (!isRecord(callee)) return false;
  if (access.kind === 'destructured') {
    return callee['type'] === 'Identifier' && callee['name'] === access.name;
  }
  const object = callee['object'];
  const property = callee['property'];
  return (
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    isRecord(object) &&
    object['name'] === access.name &&
    isRecord(property) &&
    property['name'] === 'fail'
  );
}

function isFailCall(node: unknown, access: OpContextAccess): boolean {
  return (
    isRecord(node) && node['type'] === 'CallExpression' && isFailCallee(node['callee'], access)
  );
}

/** True when the block ends with `return fail(...)`. */
export function endsWithReturnedFail(block: unknown, access: OpContextAccess): boolean {
  if (!isRecord(block) || !Array.isArray(block['body'])) return false;
  const body = block['body'] as readonly unknown[];
  const last = body[body.length - 1];
  return (
    isRecord(last) && last['type'] === 'ReturnStatement' && isFailCall(last['argument'], access)
  );
}

/** True for a callback body that is a single `fail(...)` call or a block ending with `return fail(...)`. */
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

/** The expressions of a node that count as a test of the caught value. */
function testsOf(node: NodeRecord): readonly unknown[] {
  switch (node['type']) {
    case 'IfStatement':
    case 'ConditionalExpression':
      return [node['test']];
    case 'SwitchStatement':
      return [
        node['discriminant'],
        ...(Array.isArray(node['cases'])
          ? (node['cases'] as readonly NodeRecord[]).map((clause) => clause['test'])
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

/** True when the handler rethrows or tests the caught value (a deliberate partial catch). */
export function narrowsCaught(handler: unknown, caught: string | undefined): boolean {
  if (!isRecord(handler)) return false;
  if (handler['type'] === 'ThrowStatement') return true;
  if (caught !== undefined && testsOf(handler).some((test) => mentions(test, caught))) return true;
  return childNodes(handler).some((child) => narrowsCaught(child, caught));
}

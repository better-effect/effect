import type { NodeRecord } from '../../kit/ast.ts';
import { isRecord, parentOf } from '../../kit/ast.ts';

function isFunctionLike(node: NodeRecord): boolean {
  return (
    node['type'] === 'ArrowFunctionExpression' ||
    node['type'] === 'FunctionExpression' ||
    node['type'] === 'FunctionDeclaration'
  );
}

/** The `.rejects` property of `expect(<call>).rejects...`, when the run is the subject of such a matcher. */
function rejectsProperty(call: NodeRecord): NodeRecord | undefined {
  const expectCall = parentOf(call);
  if (expectCall === undefined || expectCall['type'] !== 'CallExpression') return undefined;
  const callee = expectCall['callee'];
  if (
    !isRecord(callee) ||
    callee['type'] !== 'Identifier' ||
    callee['name'] !== 'expect' ||
    !Array.isArray(expectCall['arguments']) ||
    expectCall['arguments'][0] !== call
  ) {
    return undefined;
  }
  const member = parentOf(expectCall);
  const property = member?.['property'];
  return member !== undefined &&
    member['type'] === 'MemberExpression' &&
    member['object'] === expectCall &&
    isRecord(property) &&
    property['name'] === 'rejects'
    ? property
    : undefined;
}

function collectInspections(node: unknown, name: string, found: NodeRecord[]): void {
  const stack: unknown[] = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      stack.push(...(current as readonly unknown[]));
    } else if (isRecord(current) && typeof current['type'] === 'string') {
      const object = current['object'];
      const left = current['left'];
      const reads =
        current['type'] === 'MemberExpression' &&
        isRecord(object) &&
        object['type'] === 'Identifier' &&
        object['name'] === name &&
        current['computed'] !== true &&
        isRecord(current['property']) &&
        current['property']['name'] === '_tag';
      const tests =
        current['type'] === 'BinaryExpression' &&
        current['operator'] === 'instanceof' &&
        isRecord(left) &&
        left['type'] === 'Identifier' &&
        left['name'] === name;
      if (reads || tests) found.push(current);
      for (const [key, value] of Object.entries(current)) {
        if (key !== 'parent' && key !== 'loc' && key !== 'range') stack.push(value);
      }
    }
  }
}

/** Catch handlers of the try statements around `call` (inside the same function) that read `_tag` or use `instanceof`. */
function catchInspections(call: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  let child: NodeRecord = call;
  let current = parentOf(call);
  while (current !== undefined && !isFunctionLike(current)) {
    const handler = current['handler'];
    if (current['type'] === 'TryStatement' && current['block'] === child && isRecord(handler)) {
      const param = handler['param'];
      if (isRecord(param) && param['type'] === 'Identifier' && typeof param['name'] === 'string') {
        collectInspections(handler['body'], param['name'], found);
      }
    }
    child = current;
    current = parentOf(current);
  }
  return found;
}

/** Nodes where a rejection of `call` is inspected, so its new `OpFailure` shape matters. */
export function rejectionInspections(call: NodeRecord): readonly NodeRecord[] {
  const matcher = rejectsProperty(call);
  return matcher === undefined ? catchInspections(call) : [matcher];
}

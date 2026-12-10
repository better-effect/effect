import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { createCoreImports, isFunctionNode } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeOf } from '../kit/imports.ts';
import { listOf } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

export const LATER_GLOBALS: ReadonlySet<string> = new Set([
  'setTimeout',
  'setInterval',
  'setImmediate',
  'queueMicrotask',
]);

export const LATER_MEMBERS: ReadonlySet<string> = new Set([
  'then',
  'catch',
  'finally',
  'addEventListener',
]);

interface Handle {
  readonly kind: 'handle' | 'spawn';
  readonly name: string;
}

function spawnProperty(property: NodeRecord): Handle | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || !isRecord(key) || key['name'] !== 'spawn')
    return undefined;
  const value = property['value'];
  const target = isRecord(value) && value['type'] === 'AssignmentPattern' ? value['left'] : value;
  if (!isRecord(target) || target['type'] !== 'Identifier') return undefined;
  return { kind: 'spawn', name: String(target['name']) };
}

function handleOf(body: NodeRecord): Handle | undefined {
  const first = nodesOf(body['params'])[0];
  if (first === undefined) return undefined;
  if (first['type'] === 'Identifier') return { kind: 'handle', name: String(first['name']) };
  if (first['type'] !== 'ObjectPattern') return undefined;
  for (const property of nodesOf(first['properties'])) {
    const found = spawnProperty(property);
    if (found !== undefined) return found;
  }
  return undefined;
}

function carriers(expression: unknown): readonly NodeRecord[] {
  if (!isRecord(expression)) return [];
  if (expression['type'] === 'ObjectExpression') {
    return nodesOf(expression['properties']).flatMap((property) =>
      property['type'] === 'Property' ? carriers(property['value']) : [],
    );
  }
  if (expression['type'] === 'ArrayExpression') {
    return listOf(expression['elements']).flatMap(carriers);
  }
  return [expression];
}

function runsLater(fn: NodeRecord): boolean {
  const call = parentOf(fn);
  if (call === undefined || call['type'] !== 'CallExpression') return false;
  if (!listOf(call['arguments']).includes(fn)) return false;
  const callee = call['callee'];
  if (!isRecord(callee)) return false;
  if (callee['type'] === 'Identifier') return LATER_GLOBALS.has(String(callee['name']));
  const property = callee['property'];
  return (
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    isRecord(property) &&
    LATER_MEMBERS.has(String(property['name']))
  );
}

export const noFloatingSpawnRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-floating-spawn',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Report a scope handle used after the scope body returned, so spawned children have no owner.',
      },
      messages: messagesOf('no-floating-spawn'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const core = createCoreImports(context);

      const declaredOutside = (target: NodeRecord, body: NodeRecord): boolean => {
        let current = scopeOf(context, target);
        while (current !== null) {
          const variable = current.set.get(String(target['name']));
          if (variable !== undefined) {
            const def = variable.defs.at(0);
            if (def === undefined || !isRecord(def.name)) return true;
            const [start, end] = rangeOf(def.name);
            const [bodyStart, bodyEnd] = rangeOf(body);
            return start < bodyStart || end > bodyEnd;
          }
          current = current.upper;
        }
        return true;
      };

      const check = (body: NodeRecord, handle: Handle): void => {
        const isHandle = (node: unknown): node is NodeRecord =>
          handle.kind === 'handle' &&
          isRecord(node) &&
          node['type'] === 'Identifier' &&
          node['name'] === handle.name;
        const flag = (node: NodeRecord): void => {
          context.report({ node: asNode(node), messageId: 'escapingScope' });
        };

        const isSpawnCall = (node: NodeRecord): boolean => {
          const callee = node['callee'];
          if (!isRecord(callee)) return false;
          if (handle.kind === 'spawn') {
            return callee['type'] === 'Identifier' && callee['name'] === handle.name;
          }
          const property = callee['property'];
          return (
            callee['type'] === 'MemberExpression' &&
            callee['computed'] !== true &&
            isHandle(callee['object']) &&
            isRecord(property) &&
            property['name'] === 'spawn'
          );
        };

        const laterInside = (node: NodeRecord): boolean => {
          let current = parentOf(node);
          while (current !== undefined && current !== body) {
            if (isFunctionNode(current) && runsLater(current)) return true;
            current = parentOf(current);
          }
          return false;
        };

        const storesHandle = (node: NodeRecord): boolean => {
          const target = node['left'];
          if (!isRecord(target)) return false;
          if (target['type'] === 'MemberExpression') return true;
          return target['type'] === 'Identifier' && declaredOutside(target, body);
        };

        const flagCarried = (expression: unknown): void => {
          for (const carried of carriers(expression)) if (isHandle(carried)) flag(carried);
        };

        const inspect = (node: NodeRecord, owner: NodeRecord): void => {
          const type = node['type'];
          if (type === 'ReturnStatement' && owner === body) {
            flagCarried(node['argument']);
          } else if (type === 'AssignmentExpression' && isHandle(node['right'])) {
            if (storesHandle(node)) flag(node['right']);
          } else if (type === 'CallExpression' && isSpawnCall(node) && laterInside(node)) {
            flag(node);
          }
        };

        const walk = (node: NodeRecord, owner: NodeRecord): void => {
          inspect(node, owner);
          for (const child of childNodes(node)) walk(child, isFunctionNode(child) ? child : owner);
        };

        const inner = body['body'];
        if (isRecord(inner) && inner['type'] !== 'BlockStatement') {
          flagCarried(inner);
        }
        walk(body, body);
      };

      return {
        Program(program: Node): void {
          core.read(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const body = nodesOf(call['arguments'])[0];
          if (!core.isImported(call['callee'], 'scope')) return;
          if (body === undefined || !isFunctionNode(body)) return;
          const handle = handleOf(body);
          if (handle !== undefined) check(body, handle);
        },
      };
    },
  }),
);

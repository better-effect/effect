import type { Context, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces, isFunctionNode } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolvesToImport } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Globals whose callback runs after the scope body returned. */
export const LATER_GLOBALS: ReadonlySet<string> = new Set([
  'setTimeout',
  'setInterval',
  'setImmediate',
  'queueMicrotask',
]);

/** Members whose callback runs after the scope body returned. */
export const LATER_MEMBERS: ReadonlySet<string> = new Set([
  'then',
  'catch',
  'finally',
  'addEventListener',
]);

/** How the body reaches the scope: `s` (member `s.spawn`) or a destructured spawn name. */
interface Handle {
  readonly kind: 'handle' | 'spawn';
  readonly name: string;
}

/** The handle a destructured `spawn` property binds, or undefined for any other property. */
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
  const first = (body['params'] as readonly NodeRecord[])[0];
  if (first === undefined) return undefined;
  if (first['type'] === 'Identifier') return { kind: 'handle', name: String(first['name']) };
  if (first['type'] !== 'ObjectPattern') return undefined;
  for (const property of first['properties'] as readonly NodeRecord[]) {
    const found = spawnProperty(property);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Expressions of a returned value that carry the handle itself: the value, or members of literals. */
function carriers(expression: unknown): readonly NodeRecord[] {
  if (!isRecord(expression)) return [];
  if (expression['type'] === 'ObjectExpression') {
    return (expression['properties'] as readonly NodeRecord[]).flatMap((property) =>
      property['type'] === 'Property' ? carriers(property['value']) : [],
    );
  }
  if (expression['type'] === 'ArrayExpression') {
    return (expression['elements'] as readonly unknown[]).flatMap(carriers);
  }
  return [expression];
}

/** True when the function is a callback argument of a call that runs it after the caller returned. */
function runsLater(fn: NodeRecord): boolean {
  const call = parentOf(fn);
  if (call === undefined || call['type'] !== 'CallExpression') return false;
  if (!(call['arguments'] as readonly unknown[]).includes(fn)) return false;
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

/** Reports a scope handle that outlives the scope body. */
export const noFloatingSpawnRule: YagniRule = defineYagniRule({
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
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    const isCoreScope = (callee: NodeRecord): boolean => {
      if (coreMemberOf(callee, names, namespaces) !== 'scope') return false;
      const root = callee['type'] === 'Identifier' ? callee : callee['object'];
      return isRecord(root) && resolvesToImport(scopeOf(root), String(root['name']));
    };

    /** True when the identifier written to is declared outside the body function (or is not declared at all). */
    const declaredOutside = (target: NodeRecord, body: NodeRecord): boolean => {
      let current = scopeOf(target);
      while (current !== null) {
        const variable = current.set.get(String(target['name']));
        if (variable !== undefined) {
          const def = variable.defs[0] as { readonly name?: unknown } | undefined;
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

      /** True when `handle = ...` stores the handle into a member or an outer variable. */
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
        names = coreNames(program);
        namespaces = coreNamespaces(program);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const callee = call['callee'];
        const body = (call['arguments'] as readonly NodeRecord[])[0];
        if (!isRecord(callee) || !isCoreScope(callee)) return;
        if (body === undefined || !isFunctionNode(body)) return;
        const handle = handleOf(body);
        if (handle !== undefined) check(body, handle);
      },
    };
  },
});

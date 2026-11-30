import type { Node, Scope } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  childNodes,
  isRecord,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { enclosingFunction } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { createHandleMatcher } from '../kit/handles.ts';

/** Reports `handle.value` that is stored or returned past the block holding the handle. */
export const noEscapingLeaseValueRule: YagniRule = defineYagniRule({
  name: 'no-escaping-lease-value',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a lease or resource value that outlives its block.' },
    messages: {
      escapingLeaseValue:
        '`lease.value` is stored or returned past the lease block, so it may be disposed when used. Fix: Keep every use inside the lease block',
    },
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(program: Node): void {
      const matcher = createHandleMatcher(context, asRecord(program));
      const sourceCode = context.sourceCode;
      const scopeOf = (node: NodeRecord): Scope | null =>
        sourceCode.getScope(node as unknown as Parameters<typeof sourceCode.getScope>[0]);

      /** True when `name`, resolved from `at`, is declared outside the `block` range (or not declared at all). */
      const declaredOutside = (at: NodeRecord, name: string, block: NodeRecord): boolean => {
        const [blockStart, blockEnd] = rangeOf(block);
        let scope = scopeOf(at);
        while (scope !== null) {
          const variable = scope.set.get(name);
          if (variable !== undefined) {
            const def = variable.defs[0] as { readonly name?: unknown } | undefined;
            if (!isRecord(def?.name)) return true;
            const [start] = rangeOf(def.name);
            return start < blockStart || start >= blockEnd;
          }
          scope = scope.upper;
        }
        return true;
      };

      const targetEscapes = (target: unknown, at: NodeRecord, block: NodeRecord): boolean => {
        if (!isRecord(target)) return false;
        if (target['type'] === 'Identifier') {
          return declaredOutside(at, String(target['name']), block);
        }
        if (target['type'] !== 'MemberExpression') return false;
        let root: unknown = target;
        while (isRecord(root) && root['type'] === 'MemberExpression') root = root['object'];
        if (!isRecord(root)) return false;
        if (root['type'] === 'ThisExpression') return true;
        return root['type'] === 'Identifier' && declaredOutside(at, String(root['name']), block);
      };

      const isValueRead = (node: NodeRecord, handle: string): boolean => {
        if (node['type'] !== 'MemberExpression') return false;
        const object = node['object'];
        if (!isRecord(object) || object['type'] !== 'Identifier' || object['name'] !== handle) {
          return false;
        }
        const property = node['property'];
        if (!isRecord(property)) return false;
        return node['computed'] === true
          ? stringTextOf(property) === 'value'
          : property['type'] === 'Identifier' && property['name'] === 'value';
      };

      const escapes = (
        read: NodeRecord,
        owner: NodeRecord | undefined,
        block: NodeRecord,
      ): boolean => {
        const parent = parentOf(read);
        if (parent === undefined) return false;
        if (parent['type'] === 'AssignmentExpression') {
          return (
            parent['right'] === read &&
            parent['operator'] === '=' &&
            targetEscapes(parent['left'], read, block)
          );
        }
        return parent['type'] === 'ReturnStatement' && enclosingFunction(parent) === owner;
      };

      /** Reports every escaping `handle.value` read in the statements after the declaration. */
      const scanAfter = (
        declaration: NodeRecord,
        block: NodeRecord,
        owner: NodeRecord | undefined,
        handle: string,
      ): void => {
        const [blockStart, blockEnd] = rangeOf(block);
        const visit = (node: NodeRecord): void => {
          if (isValueRead(node, handle) && escapes(node, owner, block)) {
            context.report({ node: asNode(node), messageId: 'escapingLeaseValue' });
          }
          for (const child of childNodes(node)) visit(child);
        };
        for (const statement of childNodes(block)) {
          const [start] = rangeOf(statement);
          if (start >= rangeOf(declaration)[1] && start < blockEnd && start >= blockStart)
            visit(statement);
        }
      };

      const check = (declaration: NodeRecord): void => {
        const kind = declaration['kind'];
        if (kind !== 'using' && kind !== 'await using') return;
        const declarators = declaration['declarations'];
        const block = parentOf(declaration);
        if (!Array.isArray(declarators) || block === undefined) return;
        const owner = enclosingFunction(declaration);
        for (const declarator of declarators as readonly NodeRecord[]) {
          const id = declarator['id'];
          if (!isRecord(id) || id['type'] !== 'Identifier') continue;
          if (!matcher.isAcquisition(declarator['init'])) continue;
          scanAfter(declaration, block, owner, String(id['name']));
        }
      };

      const walk = (node: NodeRecord): void => {
        if (node['type'] === 'VariableDeclaration') check(node);
        for (const child of childNodes(node)) walk(child);
      };
      walk(asRecord(program));
    },
  }),
});

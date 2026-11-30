import type { Context, Fixer, Node, Scope } from '@oxlint/plugins';
import { asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames, resolvesToImport } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Names of the functions whose call creates a resource (released with `await using`). */
export const RESOURCE_FACTORIES: readonly string[] = ['resource'];

/** Names of the methods that take a lease (released with `await using`). */
export const LEASE_METHODS: readonly string[] = ['lease'];

/** Names of the methods that take a permit (released with `using`). */
export const PERMIT_METHODS: readonly string[] = ['acquire'];

type Keyword = 'await using' | 'using';

/** Expression wrappers that keep an identifier flowing to the same destination. */
const PASS_THROUGH: ReadonlySet<string> = new Set([
  'ObjectExpression',
  'ArrayExpression',
  'SpreadElement',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
]);

function propertyName(callee: NodeRecord): string | undefined {
  const property = callee['property'];
  return callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    isRecord(property) &&
    typeof property['name'] === 'string'
    ? property['name']
    : undefined;
}

/** True when the use of the identifier hands the handle out of its block (return, yield, member store). */
function escapes(identifier: NodeRecord): boolean {
  let child = identifier;
  let parent = parentOf(child);
  while (parent !== undefined) {
    const type = String(parent['type']);
    if (type === 'ReturnStatement' || type === 'YieldExpression') return true;
    if (type === 'ArrowFunctionExpression') return parent['body'] === child;
    if (type === 'AssignmentExpression') {
      const left = parent['left'];
      return parent['right'] === child && isRecord(left) && left['type'] === 'MemberExpression';
    }
    if (type === 'Property') {
      if (parent['value'] !== child) return false;
    } else if (!PASS_THROUGH.has(type)) {
      return false;
    }
    child = parent;
    parent = parentOf(child);
  }
  return false;
}

/** Reports a resource, lease or permit bound without `using`, and rewrites the safe cases. */
export const requireUsingRule: YagniRule = defineYagniRule({
  name: 'require-using',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: { description: 'Require `using` / `await using` for resources, leases and permits.' },
    messages: messagesOf('require-using'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();
    let imports: ReadonlyMap<string, ImportedName> = new Map();
    /** Constants bound to `resource(...)` in this file. */
    let resourceConstants: ReadonlySet<string> = new Set();
    /** Constants bound to a call rooted in a better-effect import (receivers of lease / acquire). */
    let handleSources: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    const rootOf = (node: unknown): NodeRecord | undefined => {
      let current: unknown = node;
      while (isRecord(current)) {
        if (current['type'] === 'Identifier') return current;
        if (current['type'] === 'CallExpression') current = current['callee'];
        else if (current['type'] === 'MemberExpression') current = current['object'];
        else return undefined;
      }
      return undefined;
    };

    const isBetterEffectImport = (identifier: NodeRecord): boolean => {
      const name = String(identifier['name']);
      const entry = imports.get(name);
      return (
        entry !== undefined &&
        entry.source.startsWith('@better-effect/') &&
        resolvesToImport(scopeOf(identifier), name)
      );
    };

    const isResourceCall = (node: unknown): boolean =>
      isRecord(node) &&
      node['type'] === 'CallExpression' &&
      RESOURCE_FACTORIES.includes(coreMemberOf(node['callee'], names, namespaces) ?? '');

    /** Collects the same-file constants that one hop of the matcher follows. */
    const collect = (node: NodeRecord): void => {
      if (node['type'] === 'VariableDeclarator') {
        const id = node['id'];
        const init = node['init'];
        if (isRecord(id) && id['type'] === 'Identifier' && isRecord(init)) {
          const name = String(id['name']);
          if (isResourceCall(init)) resourceConstants = new Set([...resourceConstants, name]);
          const root = rootOf(init);
          if (
            init['type'] === 'CallExpression' &&
            root !== undefined &&
            isBetterEffectImport(root)
          ) {
            handleSources = new Set([...handleSources, name]);
          }
        }
      }
      for (const child of childNodes(node)) collect(child);
    };

    /** `use(<resource>)` / `ctx.use(<resource>)` with the resource written out or bound in this file. */
    const isResourceAcquisition = (call: NodeRecord): boolean => {
      const callee = call['callee'];
      if (!isRecord(callee)) return false;
      const calls =
        callee['type'] === 'Identifier' ? callee['name'] === 'use' : propertyName(callee) === 'use';
      const args = call['arguments'];
      const first: unknown = Array.isArray(args) ? args[0] : undefined;
      if (!calls || !isRecord(first)) return false;
      return (
        isResourceCall(first) ||
        (first['type'] === 'Identifier' && resourceConstants.has(String(first['name'])))
      );
    };

    /** `<receiver>.<method>(...)` where the receiver comes from a better-effect import. */
    const isMethodAcquisition = (call: NodeRecord, methods: readonly string[]): boolean => {
      const callee = call['callee'];
      if (!isRecord(callee)) return false;
      const method = propertyName(callee);
      if (method === undefined || !methods.includes(method)) return false;
      const root = rootOf(callee['object']);
      return (
        root !== undefined &&
        (isBetterEffectImport(root) || handleSources.has(String(root['name'])))
      );
    };

    /** Keyword that releases the acquisition in `init`, or undefined when it is not an acquisition. */
    const keywordOf = (init: unknown): Keyword | undefined => {
      let expression: unknown = init;
      if (isRecord(expression) && expression['type'] === 'AwaitExpression') {
        expression = expression['argument'];
      }
      if (!isRecord(expression) || expression['type'] !== 'CallExpression') return undefined;
      if (isResourceAcquisition(expression) || isMethodAcquisition(expression, LEASE_METHODS)) {
        return 'await using';
      }
      return isMethodAcquisition(expression, PERMIT_METHODS) ? 'using' : undefined;
    };

    const handleEscapes = (declarator: NodeRecord): boolean =>
      context.sourceCode
        .getDeclaredVariables(
          declarator as unknown as Parameters<typeof context.sourceCode.getDeclaredVariables>[0],
        )
        .some((variable) =>
          variable.references.some((reference) => {
            const identifier = reference.identifier as unknown as NodeRecord;
            return identifier !== declarator['id'] && escapes(identifier);
          }),
        );

    return {
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
        imports = importedNames(program);
        resourceConstants = new Set();
        handleSources = new Set();
        collect(asRecord(program));
      },
      VariableDeclaration(node: Node): void {
        const declaration = asRecord(node);
        const kind = declaration['kind'];
        if (kind !== 'const' && kind !== 'let' && kind !== 'var') return;
        const declarators = declaration['declarations'] as readonly NodeRecord[];
        const keywords = declarators.map((declarator) => keywordOf(declarator['init']));
        if (keywords.every((keyword) => keyword === undefined)) return;
        const [declarator] = declarators;
        const keyword = keywords[0];
        const id = declarator?.['id'];
        const fixable =
          kind === 'const' &&
          declarators.length === 1 &&
          keyword !== undefined &&
          isRecord(id) &&
          id['type'] === 'Identifier' &&
          declarator !== undefined &&
          !handleEscapes(declarator);
        const [start] = rangeOf(declaration);
        context.report({
          node,
          messageId: 'requireUsing',
          ...(fixable
            ? {
                fix: (fixer: Fixer) =>
                  fixer.replaceTextRange([start, start + 'const'.length], keyword),
              }
            : {}),
        });
      },
    };
  },
});

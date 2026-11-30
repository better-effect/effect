import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  airlockWrappers,
  coreMemberOf,
  coreNames,
  coreNamespaces,
  isFunctionNode,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `networkCalls` option: function and member names that count as network calls. */
export const DEFAULT_NETWORK_CALLS: readonly string[] = ['fetch', 'send', 'request'];

/** Directory name that marks a module of airlocks (an airlock call is a network target by itself). */
export const AIRLOCK_DIR = 'airlocks';

/** Reports `retry` of a network call without `delay` or `policy`. */
export const noInstantNetworkRetryRule: YagniRule = defineYagniRule({
  name: 'no-instant-network-retry',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { networkCalls: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a retry of a network call that has no delay or policy.' },
    messages: messagesOf('no-instant-network-retry'),
  },
  defaultOptions: [{ networkCalls: DEFAULT_NETWORK_CALLS }],
  createOnce: (context) => {
    let networkCalls: readonly string[] = DEFAULT_NETWORK_CALLS;
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();
    let imports: ReadonlyMap<string, ImportedName> = new Map();
    let wrappers: ReadonlySet<string> = new Set();
    /** Same-file constants and function declarations by name. */
    let bindings: ReadonlyMap<string, NodeRecord> = new Map();

    const collectBindings = (node: NodeRecord, into: Map<string, NodeRecord>): void => {
      const id = node['id'];
      if (
        isRecord(id) &&
        id['type'] === 'Identifier' &&
        ((node['type'] === 'VariableDeclarator' && isRecord(node['init'])) ||
          node['type'] === 'FunctionDeclaration')
      ) {
        const value = node['type'] === 'VariableDeclarator' ? node['init'] : node;
        if (isRecord(value)) into.set(String(id['name']), value);
      }
      for (const child of childNodes(node)) collectBindings(child, into);
    };

    /** True when the subtree holds a call of a network function. */
    const hasNetworkCall = (node: NodeRecord): boolean => {
      if (node['type'] === 'CallExpression') {
        const callee = node['callee'];
        if (isRecord(callee)) {
          const name =
            callee['type'] === 'Identifier'
              ? callee['name']
              : callee['type'] === 'MemberExpression' && callee['computed'] !== true
                ? asRecord(callee['property'] as Node)['name']
                : undefined;
          if (typeof name === 'string' && networkCalls.includes(name)) return true;
        }
      }
      return childNodes(node).some(hasNetworkCall);
    };

    const isOpBuildCall = (node: NodeRecord): boolean =>
      node['type'] === 'CallExpression' &&
      isRecord(node['callee']) &&
      node['callee']['type'] === 'CallExpression' &&
      coreMemberOf(node['callee']['callee'], names, namespaces) === 'op';

    /** True when the subtree builds an op whose body calls a network function. */
    const buildsNetworkOp = (node: NodeRecord): boolean => {
      if (isOpBuildCall(node)) {
        const args = node['arguments'];
        const body: unknown = Array.isArray(args) ? args[0] : undefined;
        if (isRecord(body) && isFunctionNode(body) && hasNetworkCall(body)) return true;
      }
      return childNodes(node).some(buildsNetworkOp);
    };

    const isAirlockCallee = (callee: NodeRecord): boolean => {
      if (callee['type'] === 'CallExpression') {
        return coreMemberOf(callee['callee'], names, namespaces) === 'airlock';
      }
      if (callee['type'] !== 'Identifier') return false;
      const name = String(callee['name']);
      if (wrappers.has(name)) return true;
      const entry = imports.get(name);
      return entry !== undefined && entry.source.split('/').includes(AIRLOCK_DIR);
    };

    /** A retried call: an airlock call, a network op build, or a call of a same-file op factory. */
    const isNetworkCall = (target: NodeRecord): boolean => {
      const callee = target['callee'];
      if (!isRecord(callee)) return false;
      if (isAirlockCallee(callee)) return true;
      if (isOpBuildCall(target)) return buildsNetworkOp(target);
      if (callee['type'] !== 'Identifier') return false;
      const bound = bindings.get(String(callee['name']));
      return bound !== undefined && isFunctionNode(bound) && buildsNetworkOp(bound);
    };

    /** The retried expression is a network target (airlock call, network op, or a call of an op factory). */
    const isNetworkTarget = (target: NodeRecord, depth = 0): boolean => {
      if (depth > 2) return false;
      if (target['type'] === 'CallExpression') return isNetworkCall(target);
      if (target['type'] === 'Identifier') {
        const bound = bindings.get(String(target['name']));
        return bound !== undefined && !isFunctionNode(bound) && isNetworkTarget(bound, depth + 1);
      }
      return false;
    };

    /** The retry options state no wait: absent, or an object literal with neither `delay` nor `policy`. */
    const lacksWait = (options: unknown): boolean => {
      if (options === undefined) return true;
      if (!isRecord(options) || options['type'] !== 'ObjectExpression') return false;
      const properties = options['properties'] as readonly NodeRecord[];
      if (properties.some((property) => property['type'] === 'SpreadElement')) return false;
      const keyed = (key: string): NodeRecord | undefined =>
        properties.find((property) => {
          const name = property['key'];
          return (
            property['computed'] !== true &&
            isRecord(name) &&
            (name['name'] === key || name['value'] === key)
          );
        });
      if (keyed('policy') !== undefined) return false;
      const delay = keyed('delay');
      if (delay === undefined) return true;
      const value = delay['value'];
      return isRecord(value) && value['type'] === 'Literal' && value['value'] === 0;
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [{ readonly networkCalls: readonly string[] }]>(
          context,
          [{ networkCalls: DEFAULT_NETWORK_CALLS }],
        );
        networkCalls = options.networkCalls;
      },
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
        imports = importedNames(program);
        wrappers = airlockWrappers(program, names);
        const found = new Map<string, NodeRecord>();
        collectBindings(asRecord(program), found);
        bindings = found;
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        if (coreMemberOf(call['callee'], names, namespaces) !== 'retry') return;
        const args = Array.isArray(call['arguments'])
          ? (call['arguments'] as readonly unknown[])
          : [];
        const target = args[0];
        if (!isRecord(target) || !lacksWait(args[1]) || !isNetworkTarget(target)) return;
        context.report({ node: asNode(call), messageId: 'instantNetworkRetry' });
      },
    };
  },
});

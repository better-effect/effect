import type { Context, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { beCallee, betterEffectNames, betterEffectNamespaces } from '../kit/be-imports.ts';
import type { BeName } from '../kit/be-imports.ts';
import { coreNames, contextAccessOf, isFunctionNode, isOpBody } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

const STREAM_HELPERS: readonly string[] = ['forEach', 'mapOp'];

function strip(node: unknown): NodeRecord | undefined {
  let current = node;
  while (isRecord(current) && current['type'] === 'ParenthesizedExpression') {
    current = current['expression'];
  }
  return isRecord(current) ? current : undefined;
}

/** True when the subtree (nested functions excluded) contains an `await`. */
function containsAwait(node: NodeRecord): boolean {
  if (node['type'] === 'AwaitExpression') return true;
  return childNodes(node).some((child) => !isFunctionNode(child) && containsAwait(child));
}

/** Reports `use(...)` inside a stream element callback; the fix returns the op instead. */
export const noUseInStreamCallbackRule: YagniRule = defineYagniRule({
  name: 'no-use-in-stream-callback',
  meta: {
    type: 'suggestion',
    fixable: 'code',
    schema: [],
    docs: { description: 'Report `use(...)` inside a stream element callback.' },
    messages: {
      useInStreamCallback:
        '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal. Fix: return the op instead of calling `use`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: ReadonlyMap<string, BeName> = new Map();
    let namespaces: ReadonlyMap<string, string> = new Map();
    let core: CoreNames = new Map();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    /** True when the identifier `use` names core `use` or the `use` of an op context. */
    const isUse = (callee: unknown): boolean => {
      if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
      const name = String(callee['name']);
      let scope = scopeOf(callee);
      while (scope !== null) {
        const variable = scope.set.get(name);
        if (variable !== undefined) {
          const def = variable.defs[0] as
            | { readonly type?: unknown; readonly node?: unknown }
            | undefined;
          if (def?.type === 'ImportBinding') return core.get(name) === 'use';
          if (def?.type === 'Parameter' && isRecord(def.node) && isOpBody(def.node, core)) {
            const access = contextAccessOf(def.node);
            return access?.kind === 'destructured' && access.text === name;
          }
          return false;
        }
        scope = scope.upper;
      }
      return false;
    };

    const asUseCall = (node: unknown): NodeRecord | undefined => {
      const call = strip(node);
      return call?.['type'] === 'CallExpression' && isUse(call['callee']) ? call : undefined;
    };

    /** The `use(E)` call of `use(E)` / `await use(E)`, with the wrapper that spans the whole expression. */
    const unwrap = (node: unknown): { call: NodeRecord; whole: NodeRecord } | undefined => {
      const whole = strip(node);
      if (whole === undefined) return undefined;
      const inner = whole['type'] === 'AwaitExpression' ? whole['argument'] : whole;
      const call = asUseCall(inner);
      return call === undefined ? undefined : { call, whole };
    };

    const check = (callback: NodeRecord): void => {
      const body = callback['body'];
      if (!isRecord(body)) return;
      let found: { call: NodeRecord; whole: NodeRecord } | undefined;
      let expressionBody = true;
      let alone = true;
      if (body['type'] === 'BlockStatement') {
        expressionBody = false;
        const statements = Array.isArray(body['body']) ? (body['body'] as readonly unknown[]) : [];
        alone = statements.length === 1;
        for (const statement of statements) {
          if (isRecord(statement) && statement['type'] === 'ReturnStatement') {
            found = unwrap(statement['argument']);
            if (found !== undefined) break;
          }
        }
      } else found = unwrap(body);
      if (found === undefined) return;
      const { call, whole } = found;
      const args = Array.isArray(call['arguments'])
        ? (call['arguments'] as readonly NodeRecord[])
        : [];
      const only = args[0] as NodeRecord | undefined;
      const fixable =
        alone && args.length === 1 && only !== undefined && only['type'] !== 'SpreadElement';
      if (!fixable || only === undefined) {
        context.report({ node: asNode(call), messageId: 'useInStreamCallback' });
        return;
      }
      context.report({
        node: asNode(call),
        messageId: 'useInStreamCallback',
        fix: (fixer) => {
          let text = context.sourceCode.getText(asNode(only));
          if (expressionBody && only['type'] === 'ObjectExpression') text = `(${text})`;
          const edits = [fixer.replaceTextRange([rangeOf(whole)[0], rangeOf(whole)[1]], text)];
          if (callback['async'] === true && !containsAwait(only)) {
            const start = rangeOf(callback)[0];
            const source = context.sourceCode.text;
            let end = start + 'async'.length;
            while (/\s/.test(source.charAt(end))) end += 1;
            if (source.startsWith('async', start)) edits.unshift(fixer.removeRange([start, end]));
          }
          return edits;
        },
      });
    };

    return {
      before(): void {
        names = new Map();
        namespaces = new Map();
        core = new Map();
      },
      Program(program: Node): void {
        names = betterEffectNames(program);
        namespaces = betterEffectNamespaces(program);
        core = coreNames(program);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const callee = beCallee(call['callee'], names, namespaces);
        if (callee?.pkg !== 'stream' || !STREAM_HELPERS.includes(callee.name)) return;
        const args = call['arguments'];
        const callback: unknown = Array.isArray(args) ? (args as readonly unknown[])[1] : undefined;
        if (isRecord(callback) && isFunctionNode(callback)) check(callback);
      },
    };
  },
});

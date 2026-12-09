import type { Fix, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { coreNames, contextAccessOf, isFunctionNode, isOpBody } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeOf, variableNamed } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

const STREAM_HELPERS: readonly string[] = Object.freeze(['forEach', 'mapOp']);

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
export const noUseInStreamCallbackRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-use-in-stream-callback',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [],
      docs: { description: 'Report `use(...)` inside a stream element callback.' },
      messages: messagesOf('no-use-in-stream-callback'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: ReadonlyMap<string, BeName> = new Map();
      let namespaces: ReadonlyMap<string, string> = new Map();
      let core: CoreNames = new Map();

      /** Whether a definition of `name` makes it core `use` or the destructured `use` of an op context. */
      const isUseDefinition = (
        def: { readonly type?: unknown; readonly node?: unknown } | undefined,
        name: string,
      ): boolean => {
        if (def?.type === 'ImportBinding') return core.get(name) === 'use';
        if (def?.type === 'Parameter' && isRecord(def.node) && isOpBody(def.node, core)) {
          const access = contextAccessOf(def.node);
          return access?.kind === 'destructured' && access.text === name;
        }
        return false;
      };

      /** True when the identifier `use` names core `use` or the `use` of an op context. */
      const isUse = (callee: unknown): boolean => {
        if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
        const name = String(callee['name']);
        const variable = variableNamed(scopeOf(context, callee), name);
        return variable !== undefined && isUseDefinition(variable.defs[0], name);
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

      /** The `use` return of a callback body, whether the body is an expression, and whether it is a lone statement. */
      const returnedUse = (
        body: NodeRecord,
      ): {
        found: { call: NodeRecord; whole: NodeRecord } | undefined;
        expressionBody: boolean;
        alone: boolean;
      } => {
        if (body['type'] !== 'BlockStatement') {
          return { found: unwrap(body), expressionBody: true, alone: true };
        }
        const statements = Array.isArray(body['body']) ? (body['body'] as readonly unknown[]) : [];
        for (const statement of statements) {
          if (!isRecord(statement) || statement['type'] !== 'ReturnStatement') continue;
          const found = unwrap(statement['argument']);
          if (found !== undefined) {
            return { found, expressionBody: false, alone: statements.length === 1 };
          }
        }
        return { found: undefined, expressionBody: false, alone: statements.length === 1 };
      };

      /** Edits that replace the `use(E)` expression by `E`, dropping a now useless `async`. */
      const editsFor = (
        fixer: Fixer,
        callback: NodeRecord,
        whole: NodeRecord,
        only: NodeRecord,
        expressionBody: boolean,
      ): Fix[] => {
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
      };

      const check = (callback: NodeRecord): void => {
        const body = callback['body'];
        if (!isRecord(body)) return;
        const { found, expressionBody, alone } = returnedUse(body);
        if (found === undefined) return;
        const { call, whole } = found;
        const args = Array.isArray(call['arguments'])
          ? (call['arguments'] as readonly NodeRecord[])
          : [];
        const candidate: NodeRecord | undefined = args.length === 1 ? args[0] : undefined;
        const only = alone && candidate?.['type'] !== 'SpreadElement' ? candidate : undefined;
        if (only === undefined) {
          context.report({ node: asNode(call), messageId: 'useInStreamCallback' });
          return;
        }
        context.report({
          node: asNode(call),
          messageId: 'useInStreamCallback',
          fix: (fixer) => editsFor(fixer, callback, whole, only, expressionBody),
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
          const callback: unknown = Array.isArray(args)
            ? (args as readonly unknown[])[1]
            : undefined;
          if (isRecord(callback) && isFunctionNode(callback)) check(callback);
        },
      };
    },
  }),
);

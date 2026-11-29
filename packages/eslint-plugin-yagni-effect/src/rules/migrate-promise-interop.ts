import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingAutoDescendant } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { callbackSuggestion } from './migrate-promise-interop/callback.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Mapper text that rethrows the cause, making a rejection a defect. */
export const RETHROW_MAPPER = '(cause) => { throw cause; }';

/** Mapper text that keeps the raw cause as the failure. */
export const IDENTITY_MAPPER = '(cause) => cause';

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

function resolveCall(call: NodeRecord, bindings: Bindings): EffectMember | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function propertyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key) || property['computed'] === true) return undefined;
  if (key['type'] === 'Identifier') return String(key['name']);
  return key['type'] === 'Literal' && typeof key['value'] === 'string' ? key['value'] : undefined;
}

/** Source text of a `try` / `catch` property value, turning method shorthand into a function expression. */
function propertyFunctionText(source: string, property: NodeRecord): string | undefined {
  const value = property['value'];
  if (!isRecord(value) || property['kind'] !== 'init') return undefined;
  if (property['method'] !== true) return source.slice(...rangeOf(value));
  const key = property['key'] as NodeRecord;
  const rest = source.slice(rangeOf(key)[1], rangeOf(property)[1]).trimStart();
  return `${value['async'] === true ? 'async ' : ''}function ${rest}`;
}

function returnedExpressions(fn: NodeRecord): readonly NodeRecord[] {
  const body = fn['body'];
  if (!isRecord(body)) return [];
  if (body['type'] !== 'BlockStatement') return [body];
  const found: NodeRecord[] = [];
  const walk = (node: NodeRecord): void => {
    for (const child of childNodes(node)) {
      if (FUNCTION_TYPES.has(String(child['type'])) || child['type'] === 'FunctionDeclaration') {
        continue;
      }
      const argument = child['argument'];
      if (child['type'] === 'ReturnStatement' && isRecord(argument)) found.push(argument);
      walk(child);
    }
  };
  walk(body);
  return found;
}

/** Rewrites `Effect.tryPromise` / `Effect.try` / `Effect.promise` / `Effect.callback` into `fromPromise`. */
export const migratePromiseInteropRule: YagniRule = defineYagniRule({
  name: 'migrate-promise-interop',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect promise interop constructors with fromPromise.',
      url: guideUrl('promise-interop'),
    },
    messages: {
      autoFromPromise: 'Replace this call with `fromPromise(f, mapError)`; see `#promise-interop`.',
      suggestFromPromise:
        'This call has no `catch`; `fromPromise` needs a `mapError`; see `#promise-interop`.',
      fromPromiseDefaultError: 'Use `fromPromise(f, (cause) => cause)`.',
      suggestCallback:
        'Wrap this callback in `fromPromise` and `new Promise`; see `#promise-interop`.',
      callbackToPromise: 'Rewrite the callback into `fromPromise` with `new Promise`.',
      manualCallback: 'This callback has no automatic migration; see `#promise-interop`.',
      manualCatchEffect:
        'A `catch` that returns an Effect has no automatic migration; see `#promise-interop`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    const returnsEffect = (fn: unknown): boolean =>
      isRecord(fn) &&
      FUNCTION_TYPES.has(String(fn['type'])) &&
      returnedExpressions(fn).some(
        (expression) =>
          expression['type'] === 'CallExpression' &&
          resolveCall(expression, bindings)?.module === 'Effect',
      );

    const check = (node: Node): void => {
      const call = asRecord(node);
      const used = resolveCall(call, bindings);
      if (used?.module !== 'Effect') return;
      const member = used.member;
      if (
        member !== 'tryPromise' &&
        member !== 'try' &&
        member !== 'promise' &&
        member !== 'callback'
      ) {
        return;
      }
      const source = context.sourceCode.text;
      const args = call['arguments'] as readonly NodeRecord[];
      const first = args[0];
      if (args.length !== 1 || first === undefined) return;
      const [start, end] = rangeOf(call);
      const replace = (fixer: Fixer, text: string): ReturnType<Fixer['replaceTextRange']> =>
        fixer.replaceTextRange([start, end], text);
      const argText = source.slice(...rangeOf(first));

      if (member === 'callback') {
        const text = callbackSuggestion(call, first, context.sourceCode, bindings);
        if (text === undefined) {
          context.report({ node, messageId: 'manualCallback' });
          return;
        }
        context.report({
          node,
          messageId: 'suggestCallback',
          suggest: [
            { messageId: 'callbackToPromise', fix: (fixer: Fixer) => replace(fixer, text) },
          ],
        });
        return;
      }
      if (member === 'promise') {
        report(
          node,
          'autoFromPromise',
          `fromPromise(${argText}, ${RETHROW_MAPPER})`,
          call,
          replace,
        );
        return;
      }
      if (first['type'] !== 'ObjectExpression') {
        context.report({
          node,
          messageId: 'suggestFromPromise',
          suggest: [
            {
              messageId: 'fromPromiseDefaultError',
              fix: (fixer: Fixer) => replace(fixer, `fromPromise(${argText}, ${IDENTITY_MAPPER})`),
            },
          ],
        });
        return;
      }
      const properties = first['properties'] as readonly NodeRecord[];
      const byName = new Map<string, NodeRecord>();
      for (const property of properties) {
        const name = property['type'] === 'Property' ? propertyName(property) : undefined;
        if (name === undefined || byName.has(name)) return;
        byName.set(name, property);
      }
      const tryProperty = byName.get('try');
      const catchProperty = byName.get('catch');
      if (byName.size !== 2 || tryProperty === undefined || catchProperty === undefined) return;
      if (returnsEffect(catchProperty['value'])) {
        context.report({ node, messageId: 'manualCatchEffect' });
        return;
      }
      const tryText = propertyFunctionText(source, tryProperty);
      const catchText = propertyFunctionText(source, catchProperty);
      if (tryText === undefined || catchText === undefined) return;
      report(node, 'autoFromPromise', `fromPromise(${tryText}, ${catchText})`, call, replace);
    };

    const report = (
      node: Node,
      messageId: string,
      text: string,
      call: NodeRecord,
      replace: (fixer: Fixer, text: string) => ReturnType<Fixer['replaceTextRange']>,
    ): void => {
      if (hasPendingAutoDescendant(asNode(call), bindings)) {
        context.report({ node, messageId });
        return;
      }
      context.report({ node, messageId, fix: (fixer: Fixer) => replace(fixer, text) });
    };

    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: check,
    };
  },
});

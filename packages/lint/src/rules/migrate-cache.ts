import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { ttlText } from './migrate-cache/ttl.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Parameter name of the generated `key` function when the lookup does not name one. */
export const DEFAULT_KEY_PARAM = 'k';

const CALLABLE_RECEIVERS: ReadonlySet<string> = new Set([
  'Identifier',
  'MemberExpression',
  'CallExpression',
]);

function propertyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return typeof key['name'] === 'string' ? key['name'] : undefined;
}

function lineIndent(sourceCode: SourceCode, node: NodeRecord): string {
  const [start] = rangeOf(node);
  const text = sourceCode.text;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, start))?.[0] ?? '';
}

/** Suggests Effect `Cache.make`, `Cache.makeWith` and `Cache.get` as a better-effect `memo`. */
export const migrateCacheRule: YagniRule = defineYagniRule({
  name: 'migrate-cache',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect Cache with a memoised factory built by memo.',
      url: guideUrl('cache-memo'),
    },
    messages: {
      suggestMemo:
        'Replace this cache with `memo(factory, { key, ttl, capacity })`; see `#cache-memo`.',
      toMemo: 'Rewrite into `memo`.',
      suggestCacheGet: 'Call the memoised factory instead of `Cache.get`; see `#cache-memo`.',
      callMemo: 'Call the memoised factory with the key.',
      manualTtl:
        'This TTL cannot be translated automatically; `ttl` receives a Result, not an Exit; see `#cache-memo`.',
      manualCacheApi:
        'Use `invalidate`, `clear` and `peek` on the memoised function; see `#cache-memo`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();

    const text = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));

    const suggestion = (messageId: string, node: NodeRecord, replacement: string) => ({
      messageId,
      fix: (fixer: Fixer) =>
        fixer.replaceTextRange([...rangeOf(node)] as [number, number], replacement),
    });

    /** Key function text for a lookup, or undefined when the memo needs no key. */
    const keyText = (lookup: NodeRecord, isMake: boolean): string | undefined => {
      const isFunction =
        lookup['type'] === 'ArrowFunctionExpression' || lookup['type'] === 'FunctionExpression';
      const params = isFunction ? (lookup['params'] as readonly NodeRecord[]) : [];
      const only = params.length === 1 ? params[0] : undefined;
      if (only?.['type'] === 'Identifier' && typeof only['name'] === 'string') {
        return `(${only['name']}) => ${only['name']}`;
      }
      return isMake ? `(${DEFAULT_KEY_PARAM}) => ${DEFAULT_KEY_PARAM}` : undefined;
    };

    const migrateMake = (node: NodeRecord, member: 'make' | 'makeWith'): void => {
      const args = node['arguments'] as readonly NodeRecord[];
      const isMake = member === 'make';
      const options = isMake ? args[0] : args[1];
      if (
        args.length !== (isMake ? 1 : 2) ||
        options === undefined ||
        options['type'] !== 'ObjectExpression' ||
        args.some((arg) => arg['type'] === 'SpreadElement')
      ) {
        context.report({ node: asNode(node), messageId: 'manualCacheApi' });
        return;
      }
      let lookup: NodeRecord | undefined = isMake ? undefined : args[0];
      const parts: string[] = [];
      for (const property of options['properties'] as readonly NodeRecord[]) {
        const name = propertyName(property);
        const value = property['value'];
        if (name === undefined || !isRecord(value)) {
          context.report({ node: asNode(node), messageId: 'manualCacheApi' });
          return;
        }
        if (isMake && name === 'lookup') lookup = value;
        else if (name === 'timeToLive') {
          const ttl = ttlText(context.sourceCode, value, bindings);
          if (ttl === undefined) {
            context.report({ node: asNode(node), messageId: 'manualTtl' });
            return;
          }
          parts.push(`ttl: ${ttl}`);
        } else parts.push(text(property));
      }
      if (lookup === undefined) {
        context.report({ node: asNode(node), messageId: 'manualCacheApi' });
        return;
      }
      const key = keyText(lookup, isMake);
      if (key !== undefined) parts.unshift(`key: ${key}`);
      const multiline = text(options).includes('\n');
      const indent = lineIndent(context.sourceCode, node);
      const body = multiline
        ? `{\n${parts.map((part) => `${indent}  ${part},\n`).join('')}${indent}}`
        : `{ ${parts.join(', ')} }`;
      context.report({
        node: asNode(node),
        messageId: 'suggestMemo',
        suggest: [suggestion('toMemo', node, `memo(${text(lookup)}, ${body})`)],
      });
    };

    const migrateGet = (node: NodeRecord): void => {
      const args = node['arguments'] as readonly NodeRecord[];
      const [cache, key] = args;
      if (
        args.length !== 2 ||
        cache === undefined ||
        key === undefined ||
        args.some((arg) => arg['type'] === 'SpreadElement')
      ) {
        context.report({ node: asNode(node), messageId: 'manualCacheApi' });
        return;
      }
      const receiver = CALLABLE_RECEIVERS.has(String(cache['type']))
        ? text(cache)
        : `(${text(cache)})`;
      context.report({
        node: asNode(node),
        messageId: 'suggestCacheGet',
        suggest: [suggestion('callMemo', node, `${receiver}(${text(key)})`)],
      });
    };

    const check = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module !== 'Cache') return;
      if (use.member === 'make' || use.member === 'makeWith') migrateMake(record, use.member);
      else if (use.member === 'get') migrateGet(record);
      else context.report({ node, messageId: 'manualCacheApi' });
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

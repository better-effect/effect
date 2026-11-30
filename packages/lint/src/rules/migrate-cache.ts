import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { emittedName, isEmitted } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import type { RuleHints } from '../kit/cross-file-hints.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { hoistEdits, planHoist, useWrapperOf } from './migrate-cache/hoist.ts';
import { ttlText } from './migrate-cache/ttl.ts';
import { descendantsOf } from './migrate-services/edits.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [{ readonly memoExports: RuleHints['memoExports'] }];
const DEFAULT_OPTIONS: Options = [{ memoExports: [] }];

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

/** Rewrites Effect `Cache.make`, `Cache.makeWith`, `Cache.get` and the maintenance members into `memo` forms. */
export const migrateCacheRule: YagniRule = defineYagniRule({
  name: 'migrate-cache',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { memoExports: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Replace Effect Cache with a memoised factory built by memo.',
      url: guideUrl('cache-memo'),
    },
    messages: messagesOf('migrate-cache'),
  },
  defaultOptions: DEFAULT_OPTIONS,
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let hinted: ReadonlySet<string> = new Set();

    const text = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));

    const replaceFix = (node: NodeRecord, replacement: string) => (fixer: Fixer) =>
      fixer.replaceTextRange([...rangeOf(node)] as [number, number], replacement);

    /** Lookup text for `memo` (function references are wrapped) and its key option, or undefined when no key can be built. */
    const lookupParts = (
      lookup: NodeRecord,
    ): { readonly lookup: string; readonly key: string | undefined } | undefined => {
      if (lookup['type'] === 'ArrowFunctionExpression' || lookup['type'] === 'FunctionExpression') {
        const params = lookup['params'] as readonly NodeRecord[];
        const only = params[0];
        if (params.length === 0) return { lookup: text(lookup), key: undefined };
        if (params.length === 1 && only?.['type'] === 'Identifier') {
          const name = String(only['name']);
          return { lookup: text(lookup), key: `(${name}) => ${name}` };
        }
        return undefined;
      }
      if (lookup['type'] !== 'Identifier' && lookup['type'] !== 'MemberExpression')
        return undefined;
      return {
        lookup: `(${DEFAULT_KEY_PARAM}) => ${text(lookup)}(${DEFAULT_KEY_PARAM})`,
        key: `(${DEFAULT_KEY_PARAM}) => ${DEFAULT_KEY_PARAM}`,
      };
    };

    const migrateMake = (node: NodeRecord, member: 'make' | 'makeWith'): void => {
      const args = node['arguments'] as readonly NodeRecord[];
      const isMake = member === 'make';
      const options = isMake ? args[0] : args[1];
      const shapeProblem = (): void => {
        context.report({ node: asNode(node), messageId: 'fallbackCacheShape' });
      };
      if (
        args.length !== (isMake ? 1 : 2) ||
        options === undefined ||
        options['type'] !== 'ObjectExpression' ||
        args.some((arg) => arg['type'] === 'SpreadElement')
      ) {
        shapeProblem();
        return;
      }
      let lookup: NodeRecord | undefined = isMake ? undefined : args[0];
      const parts: string[] = [];
      for (const property of options['properties'] as readonly NodeRecord[]) {
        const name = propertyName(property);
        const value = property['value'];
        if (name === undefined || !isRecord(value)) {
          shapeProblem();
          return;
        }
        if (isMake && name === 'lookup') lookup = value;
        else if (name === 'timeToLive') {
          const ttl = ttlText(context.sourceCode, value, bindings);
          if (ttl === undefined) {
            context.report({ node: asNode(value), messageId: 'fallbackTtl' });
            return;
          }
          parts.push(`ttl: ${ttl}`);
        } else if (name === 'capacity') parts.push(text(property));
        else if (name === 'requireServicesAt') continue;
        else {
          shapeProblem();
          return;
        }
      }
      const converted = lookup === undefined ? undefined : lookupParts(lookup);
      if (converted === undefined) {
        shapeProblem();
        return;
      }
      if (converted.key !== undefined) parts.unshift(`key: ${converted.key}`);
      const multiline = text(options).includes('\n');
      const build = (indent: string): string => {
        const body = multiline
          ? `{\n${parts.map((part) => `${indent}  ${part},\n`).join('')}${indent}}`
          : `{ ${parts.join(', ')} }`;
        return `${emittedName(context.sourceCode, 'memo')}(${converted.lookup}, ${body})`;
      };
      const parent = parentOf(node);
      const wrapper = useWrapperOf(node);
      const plan = wrapper === undefined ? undefined : planHoist(node, wrapper);
      if (plan !== undefined) {
        const declaration = `const ${plan.name} = ${build(lineIndent(context.sourceCode, plan.host))};`;
        context.report({
          node: asNode(node),
          messageId: 'autoMemoHoist',
          fix: (fixer: Fixer) =>
            hoistEdits(context.sourceCode, plan, declaration).map((edit) =>
              fixer.replaceTextRange([...edit.range] as [number, number], edit.text),
            ),
        });
        return;
      }
      const replaced =
        wrapper ??
        (parent?.['type'] === 'YieldExpression' && parent['delegate'] === true ? parent : node);
      context.report({
        node: asNode(node),
        messageId: 'autoMemo',
        fix: replaceFix(replaced, build(lineIndent(context.sourceCode, node))),
      });
    };

    /** Receiver text of a call or member access on the cache expression. */
    const receiverText = (cache: NodeRecord): string =>
      CALLABLE_RECEIVERS.has(String(cache['type'])) ? text(cache) : `(${text(cache)})`;

    /** True when `name` is built in this file by `Cache.make|makeWith` over a lookup function with no parameters (T-1335). */
    const hasKeylessLookup = (from: NodeRecord, name: string): boolean => {
      let root: NodeRecord | undefined = from;
      while (root !== undefined && root['type'] !== 'Program') root = parentOf(root);
      if (root === undefined) return false;
      return descendantsOf(root).some((declarator) => {
        const id = declarator['id'];
        const init = declarator['init'];
        if (declarator['type'] !== 'VariableDeclarator' || !isRecord(id) || id['name'] !== name) {
          return false;
        }
        if (!isRecord(init)) return false;
        return [init, ...descendantsOf(init)].some((call) => {
          const callee = call['callee'];
          if (call['type'] !== 'CallExpression' || !isRecord(callee)) return false;
          const args = call['arguments'] as readonly NodeRecord[];
          const [first] = args;
          // An already migrated `memo(() => ...)` counts too: a later pass must see the same arity.
          const migrated = callee['type'] === 'Identifier' && isEmitted(callee['name'], 'memo');
          const use = migrated ? undefined : resolveEffectMember(asNode(callee), bindings);
          if (
            !migrated &&
            (use?.module !== 'Cache' || (use.member !== 'make' && use.member !== 'makeWith'))
          ) {
            return false;
          }
          let lookup: unknown = first;
          if (use?.member === 'make') {
            lookup =
              first?.['type'] === 'ObjectExpression'
                ? (first['properties'] as readonly NodeRecord[]).find(
                    (property) => propertyName(property) === 'lookup',
                  )?.['value']
                : undefined;
          }
          return (
            isRecord(lookup) &&
            (lookup['type'] === 'ArrowFunctionExpression' ||
              lookup['type'] === 'FunctionExpression') &&
            (lookup['params'] as readonly NodeRecord[]).length === 0
          );
        });
      });
    };

    /** A key that cannot have a side effect, so a key-less memo may drop it. */
    const isInertKey = (key: NodeRecord): boolean => {
      switch (key['type']) {
        case 'Literal':
        case 'Identifier':
          return true;
        case 'TemplateLiteral':
          return (key['expressions'] as readonly NodeRecord[]).length === 0;
        case 'MemberExpression':
          return key['computed'] !== true && isRecord(key['object']) && isInertKey(key['object']);
        default:
          return false;
      }
    };

    const migrateCall = (node: NodeRecord, member: string): void => {
      const args = node['arguments'] as readonly NodeRecord[];
      const [cache, key] = args;
      const plain = !args.some((arg) => arg['type'] === 'SpreadElement') && cache !== undefined;
      let replacement: string | undefined;
      // A key-less lookup makes a memo of no arguments: its key is `undefined` (T-1335).
      const keyless =
        plain &&
        (member === 'get' || member === 'invalidate') &&
        args.length === 2 &&
        cache['type'] === 'Identifier' &&
        hasKeylessLookup(node, String(cache['name']));
      if (keyless && key !== undefined) {
        if (isInertKey(key)) {
          replacement =
            member === 'get' ? `${receiverText(cache)}()` : `${receiverText(cache)}.invalidate()`;
        }
      } else if (plain && member === 'get' && args.length === 2 && key !== undefined) {
        replacement = `${receiverText(cache)}(${text(key)})`;
      } else if (plain && member === 'invalidate' && args.length === 2 && key !== undefined) {
        replacement = `${receiverText(cache)}.invalidate(${text(key)})`;
      } else if (plain && member === 'invalidateAll' && args.length === 1) {
        replacement = `${receiverText(cache)}.clear()`;
      }
      if (replacement === undefined) {
        context.report({ node: asNode(node), messageId: 'fallbackCacheMember' });
        return;
      }
      context.report({
        node: asNode(node),
        messageId: member === 'get' ? 'autoCacheGet' : 'autoCacheMember',
        fix: replaceFix(node, replacement),
      });
    };

    const check = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module !== 'Cache') return;
      if (use.member === 'make' || use.member === 'makeWith') migrateMake(record, use.member);
      else migrateCall(record, use.member);
    };

    /** True when `name` is declared in the file as `const name = Cache.make|makeWith(...)`. */
    const isCacheConstruction = (from: NodeRecord, name: string): boolean => {
      let root: NodeRecord | undefined = from;
      while (root !== undefined && root['type'] !== 'Program') root = parentOf(root);
      if (root === undefined) return false;
      return descendantsOf(root).some((node) => {
        const init = node['init'];
        const callee = isRecord(init) ? init['callee'] : undefined;
        const id = node['id'];
        if (
          node['type'] !== 'VariableDeclarator' ||
          !isRecord(init) ||
          init['type'] !== 'CallExpression' ||
          !isRecord(callee) ||
          callee['type'] !== 'MemberExpression' ||
          !isRecord(id) ||
          id['name'] !== name
        ) {
          return false;
        }
        const use = resolveEffectMember(asNode(callee), bindings);
        return use?.module === 'Cache' && (use.member === 'make' || use.member === 'makeWith');
      });
    };

    /** True when `node` is an identifier the option lists or a construction declared in this file. */
    const isMemoRead = (node: unknown, from: NodeRecord): node is NodeRecord =>
      isRecord(node) &&
      node['type'] === 'Identifier' &&
      (hinted.has(String(node['name'])) || isCacheConstruction(from, String(node['name'])));

    /** `yield* construction` reads the memoised function itself: the memo is not an op. */
    const checkYield = (node: Node): void => {
      const record = asRecord(node);
      const argument = record['argument'];
      if (record['delegate'] !== true || !isMemoRead(argument, record)) return;
      context.report({
        node,
        messageId: 'autoMemo',
        fix: replaceFix(record, text(argument)),
      });
    };

    /** `await use(listed)` (a read migrate-gen already rewrote) is the memoised function itself too. */
    const checkAwait = (node: Node): void => {
      const record = asRecord(node);
      const call = record['argument'];
      if (!isRecord(call) || call['type'] !== 'CallExpression') return;
      const callee = call['callee'];
      const args = call['arguments'] as readonly NodeRecord[];
      const [only] = args;
      if (
        !isRecord(callee) ||
        callee['type'] !== 'Identifier' ||
        callee['name'] !== 'use' ||
        args.length !== 1 ||
        only?.['type'] !== 'Identifier' ||
        !hinted.has(String(only['name']))
      ) {
        return;
      }
      context.report({ node, messageId: 'autoMemo', fix: replaceFix(record, text(only)) });
    };

    return {
      before(): void {
        const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
        hinted = new Set(options.memoExports);
      },
      YieldExpression: checkYield,
      AwaitExpression: checkAwait,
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

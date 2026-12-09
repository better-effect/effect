import type { Context, ESTree, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { RuleHints } from '../kit/cross-file-hints.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import type { Bindings, CacheFile } from './migrate-cache/cache-file.ts';
import { migrateMake } from './migrate-cache/construction.ts';
import { checkAwait, checkYield, migrateCall } from './migrate-cache/cache-use.ts';

export { DEFAULT_KEY_PARAM } from './migrate-cache/memo-call.ts';

type Options = readonly [{ readonly memoExports: RuleHints['memoExports'] }];

const DEFAULT_OPTIONS: Options = Object.freeze([Object.freeze({ memoExports: Object.freeze([]) })]);

function checkCall(context: Context, file: CacheFile, node: Node): void {
  const record = asRecord(node);
  const callee = record['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
  const use = resolveEffectMember(asNode(callee), file.bindings);
  if (use?.module !== 'Cache') return;
  if (use.member === 'make' || use.member === 'makeWith')
    migrateMake(context, file, record, use.member);
  else migrateCall(context, file, record, use.member);
}

/** Rewrites Effect `Cache.make`, `Cache.makeWith`, `Cache.get` and the maintenance members into `memo` forms. */
export const migrateCacheRule: YagniRule = Object.freeze(
  defineYagniRule({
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
      const file = (): CacheFile => ({ sourceCode: context.sourceCode, bindings, hinted });
      return {
        before(): void {
          const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
          hinted = new Set(options.memoExports);
        },
        YieldExpression(node: Node): void {
          checkYield(context, file(), node);
        },
        AwaitExpression(node: Node): void {
          checkAwait(context, file(), node);
        },
        Program(program: Node): void {
          bindings = collectBindingsWithGlobals(
            context.sourceCode,
            program as unknown as ESTree.Program,
          );
        },
        CallExpression(node: Node): void {
          checkCall(context, file(), node);
        },
      };
    },
  }),
);

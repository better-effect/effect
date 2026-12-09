import type { Context, Fixer, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { coreNames, isOpBody } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isImportedCallee } from '../kit/imports.ts';
import { propertyKeyName } from '../kit/options.ts';
import { thousandfold } from './no-suspicious-duration/seconds.ts';

/** Numbers below this many milliseconds are reported as probably meant in seconds. */
export const DEFAULT_MIN_MS = 50;

/** Option keys whose number is a duration in milliseconds. */
export const MS_KEYS: readonly string[] = Object.freeze([
  'delay',
  'maxDelay',
  'max',
  'base',
  'ttl',
  'windowMs',
  'idleTtl',
  'maxWait',
  'abandonAfter',
  'releaseDeadline',
]);

/** A block comment reading exactly `ms`, after nothing but spaces or tabs (sticky: matched at `lastIndex`). */
const UNIT_COMMENT = /[ \t]*\/\*\s*ms\s*\*\//y;

/** True when the unit comment `/* ms *\/` starts right after `end` in `text`. */
function hasUnitCommentAt(text: string, end: number): boolean {
  UNIT_COMMENT.lastIndex = end;
  return UNIT_COMMENT.test(text);
}

/** Options of `no-suspicious-duration`. */
export interface NoSuspiciousDurationOptions {
  /** Smallest number of milliseconds that is not suspicious; `0` accepts every number. */
  readonly minMs?: number;
}

/** Reports a small non-zero number in a milliseconds position . */
export const noSuspiciousDurationRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-suspicious-duration',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { minMs: { type: 'number', minimum: 0 } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report a small number passed as milliseconds that probably means seconds.',
      },
      messages: {
        suspiciousDuration:
          'A number under 50 is passed as milliseconds, which is almost always seconds. Fix: Write the value in ms, for example `30_000`',
        toMilliseconds:
          'The number reads as seconds. Fix: Replace it with the value in milliseconds, for example `30_000`',
        markMilliseconds:
          'The number is meant in milliseconds. Fix: Add the unit comment `/* ms */` right after the number',
      },
    },
    defaultOptions: [{ minMs: DEFAULT_MIN_MS }],
    createOnce: (context) => {
      let minMs = DEFAULT_MIN_MS;
      return {
        before(): void {
          const [options] = readOptions<readonly [NoSuspiciousDurationOptions]>(context, [
            { minMs: DEFAULT_MIN_MS },
          ]);
          minMs = options.minMs ?? DEFAULT_MIN_MS;
        },
        Program(program: Node): void {
          const names = betterEffectNames(program);
          const namespaces = betterEffectNamespaces(program);
          const opNames = coreNames(program);
          const sourceCode = context.sourceCode;
          const scopeOf = (node: NodeRecord): Scope | null =>
            sourceCode.getScope(asNode(node) as Parameters<Context['sourceCode']['getScope']>[0]);
          const importedExport = (callee: unknown): string | undefined => {
            const found = beCallee(callee, names, namespaces);
            if (found === undefined || !isRecord(callee)) return undefined;
            return isImportedCallee(context, callee) ? found.name : undefined;
          };
          /** `sleep` bound by destructuring the parameter of an op body. */
          const isContextSleep = (callee: unknown): boolean => {
            if (
              !isRecord(callee) ||
              callee['type'] !== 'Identifier' ||
              callee['name'] !== 'sleep'
            ) {
              return false;
            }
            for (let scope = scopeOf(callee); scope !== null; scope = scope.upper) {
              const variable = scope.set.get('sleep');
              if (variable === undefined) continue;
              const def = variable.defs[0] as
                | { readonly type?: unknown; readonly node?: unknown }
                | undefined;
              return def?.type === 'Parameter' && isRecord(def.node) && isOpBody(def.node, opNames);
            }
            return false;
          };
          const check = (value: unknown): void => {
            if (!isRecord(value) || value['type'] !== 'Literal') return;
            const number = value['value'];
            if (typeof number !== 'number' || !(number > 0 && number < minMs)) return;
            if (hasUnitCommentAt(sourceCode.text, rangeOf(value)[1])) return;
            const replacement = thousandfold(sourceCode.getText(asNode(value)));
            const marked = {
              messageId: 'markMilliseconds',
              fix: (fixer: Fixer) => fixer.insertTextAfter(asNode(value), ' /* ms */'),
            };
            context.report({
              node: asNode(value),
              messageId: 'suspiciousDuration',
              suggest:
                replacement === undefined
                  ? [marked]
                  : [
                      {
                        messageId: 'toMilliseconds',
                        fix: (fixer: Fixer) => fixer.replaceText(asNode(value), replacement),
                      },
                      marked,
                    ],
            });
          };
          const checkMsKeys = (args: readonly unknown[]): void => {
            for (const arg of args) {
              if (!isRecord(arg) || arg['type'] !== 'ObjectExpression') continue;
              for (const property of arg['properties'] as readonly NodeRecord[]) {
                const key = propertyKeyName(property);
                if (key !== undefined && MS_KEYS.includes(key)) check(property['value']);
              }
            }
          };
          const visitCall = (call: NodeRecord): void => {
            const args = Array.isArray(call['arguments'])
              ? (call['arguments'] as readonly unknown[])
              : [];
            const callee = call['callee'];
            const exported = importedExport(callee);
            if (exported === 'sleep' || (exported === undefined && isContextSleep(callee)))
              check(args[0]);
            if (exported === 'timeout') check(args[1]);
            if (exported !== undefined) checkMsKeys(args);
          };
          const walk = (node: NodeRecord): void => {
            if (node['type'] === 'CallExpression') visitCall(node);
            for (const child of childNodes(node)) walk(child);
          };
          walk(asRecord(program));
        },
      };
    },
  }),
);

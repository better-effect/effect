import type { Fixer, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, nodesOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { listOf, scopeAt } from '../kit/node-guards.ts';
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

export const DEFAULT_MINIMUM = 50;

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

function hasUnitCommentAt(text: string, end: number): boolean {
  const unitComment = /[ \t]*\/\*\s*ms\s*\*\//y;
  unitComment.lastIndex = end;
  return unitComment.test(text);
}

export interface NoSuspiciousDurationOptions {
  readonly minimum?: number;
}

export const noSuspiciousDurationRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-suspicious-duration',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { minimum: { type: 'number', minimum: 0 } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report a small number passed as milliseconds that probably means seconds.',
      },
      messages: {
        suspiciousDuration:
          'A number under {{minimum}} is passed as milliseconds, which is almost always seconds. Fix: Write the value in ms, for example `30_000`',
        toMilliseconds:
          'The number reads as seconds. Fix: Replace it with the value in milliseconds, for example `30_000`',
        markMilliseconds:
          'The number is meant in milliseconds. Fix: Add the unit comment `/* ms */` right after the number',
      },
    },
    defaultOptions: [{ minimum: DEFAULT_MINIMUM }],
    createOnce: (context) => {
      let minimum = DEFAULT_MINIMUM;
      return {
        before(): void {
          const [options] = readOptions<readonly [NoSuspiciousDurationOptions]>(context, [
            { minimum: DEFAULT_MINIMUM },
          ]);
          minimum = options.minimum ?? DEFAULT_MINIMUM;
        },
        Program(program: Node): void {
          const names = betterEffectNames(program);
          const namespaces = betterEffectNamespaces(program);
          const opNames = coreNames(program);
          const sourceCode = context.sourceCode;
          const scopeOf = (node: NodeRecord): Scope | null => scopeAt(sourceCode, node);
          const importedExport = (callee: unknown): string | undefined => {
            const found = beCallee(callee, names, namespaces);
            if (found === undefined || !isRecord(callee)) return undefined;
            return isImportedCallee(context, callee) ? found.name : undefined;
          };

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
              const def = variable.defs.at(0);
              return def?.type === 'Parameter' && isRecord(def.node) && isOpBody(def.node, opNames);
            }
            return false;
          };
          const check = (value: unknown): void => {
            if (!isRecord(value) || value['type'] !== 'Literal') return;
            const number = value['value'];
            if (typeof number !== 'number' || !(number > 0 && number < minimum)) return;
            if (hasUnitCommentAt(sourceCode.text, rangeOf(value)[1])) return;
            const replacement = thousandfold(sourceCode.getText(asNode(value)));
            const marked = {
              messageId: 'markMilliseconds',
              fix: (fixer: Fixer) => fixer.insertTextAfter(asNode(value), ' /* ms */'),
            };
            context.report({
              node: asNode(value),
              messageId: 'suspiciousDuration',
              data: { minimum: String(minimum) },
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
              for (const property of nodesOf(arg['properties'])) {
                const key = propertyKeyName(property);
                if (key !== undefined && MS_KEYS.includes(key)) check(property['value']);
              }
            }
          };
          const visitCall = (call: NodeRecord): void => {
            const args = listOf(call['arguments']);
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

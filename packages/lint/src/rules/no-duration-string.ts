import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, rangeOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { accessOfParam, coreNames, namesContextMember, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { durationTextToMs, formatMilliseconds } from '../kit/duration-grammar.ts';
import { effectBindingsOf, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { importedNames } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { listOf } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_TIME_KEYS: readonly string[] = Object.freeze([
  'delay',
  'ttl',
  'abandonAfter',
  'max',
]);

export const EFFECT_DURATION_CALLS: readonly string[] = Object.freeze([
  'Effect.sleep',
  'Effect.timeout',
  'Effect.timeoutFail',
  'Effect.timeoutTo',
  'Effect.delay',
  'Schedule.spaced',
  'Schedule.fixed',
  'Schedule.windowed',
  'Schedule.exponential',
]);

function keyOf(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  const name = key['name'] ?? key['value'];
  return typeof name === 'string' ? name : undefined;
}

export const noDurationStringRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-duration-string',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { timeKeys: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report durations written as strings; durations are plain milliseconds.',
      },
      messages: messagesOf('no-duration-string'),
    },
    defaultOptions: [{ timeKeys: DEFAULT_TIME_KEYS }],
    createOnce: (context) => {
      let timeKeys: readonly string[] = DEFAULT_TIME_KEYS;
      let names: CoreNames = new Map();
      let imports: ReadonlyMap<string, ImportedName> = new Map();
      let bindings: ReadonlyMap<string, EffectBinding> = new Map();

      const reportString = (node: unknown): void => {
        const text = stringTextOf(node);
        if (text === undefined || !isRecord(node)) return;
        const ms = durationTextToMs(text);
        const [start, end] = rangeOf(node);
        context.report({
          node: asNode(node),
          messageId: 'durationString',
          ...(ms === undefined
            ? {}
            : {
                fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], formatMilliseconds(ms)),
              }),
        });
      };

      const betterEffectImport = (callee: NodeRecord): ImportedName | undefined => {
        const identifier = callee['type'] === 'MemberExpression' ? callee['object'] : callee;
        if (!isRecord(identifier) || identifier['type'] !== 'Identifier') return undefined;
        const entry = imports.get(String(identifier['name']));
        return entry?.source.startsWith('@better-effect/') === true ? entry : undefined;
      };

      const isContextSleep = (call: NodeRecord, callee: NodeRecord): boolean => {
        const body = opBodyAt(call, names);
        const params = body?.['params'];
        const access = accessOfParam(listOf(params).at(0), 'sleep');
        return access !== undefined && namesContextMember(callee, access, 'sleep');
      };

      const reportTimeKeys = (args: readonly unknown[]): void => {
        for (const argument of args) {
          if (!isRecord(argument) || argument['type'] !== 'ObjectExpression') continue;
          for (const property of nodesOf(argument['properties'])) {
            const key = keyOf(property);
            if (key !== undefined && timeKeys.includes(key)) reportString(property['value']);
          }
        }
      };

      const reportImportedCall = (
        entry: ImportedName,
        callee: NodeRecord,
        args: readonly unknown[],
      ): void => {
        reportTimeKeys(args);
        if (callee['type'] !== 'Identifier') return;
        if (entry.imported === 'sleep') reportString(args[0]);
        if (entry.imported === 'timeout') reportString(args[1]);
      };

      const checkCall = (call: NodeRecord, callee: NodeRecord, args: readonly unknown[]): void => {
        const entry = betterEffectImport(callee);
        if (entry !== undefined) reportImportedCall(entry, callee, args);
        if (isContextSleep(call, callee)) reportString(args[0]);
        const resolved = resolveEffectMember(asNode(callee), bindings);
        if (
          resolved !== undefined &&
          EFFECT_DURATION_CALLS.includes(`${resolved.module}.${resolved.member}`)
        ) {
          for (const argument of args) reportString(argument);
        }
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly timeKeys: readonly string[] }]>(
            context,
            [{ timeKeys: DEFAULT_TIME_KEYS }],
          );
          timeKeys = options.timeKeys;
        },
        Program(program: Node): void {
          names = coreNames(program);
          imports = importedNames(program);
          bindings = effectBindingsOf(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const callee = call['callee'];
          if (!isRecord(callee)) return;
          checkCall(call, callee, listOf(call['arguments']));
        },
      };
    },
  }),
);

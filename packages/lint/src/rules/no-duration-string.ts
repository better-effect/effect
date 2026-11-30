import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf, stringTextOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { accessOfParam, coreNames, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { durationTextToMs, formatMilliseconds } from '../kit/duration-grammar.ts';
import { collectEffectBindings, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { importedNames } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `timeKeys` option: option keys of better-effect calls that hold a duration in milliseconds. */
export const DEFAULT_TIME_KEYS: readonly string[] = ['delay', 'ttl', 'abandonAfter', 'max'];

/** Leftover Effect member calls whose string arguments are durations. */
export const EFFECT_DURATION_CALLS: readonly string[] = [
  'Effect.sleep',
  'Effect.timeout',
  'Effect.timeoutFail',
  'Effect.timeoutTo',
  'Effect.delay',
  'Schedule.spaced',
  'Schedule.fixed',
  'Schedule.windowed',
  'Schedule.exponential',
];

function keyOf(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  const name = key['name'] ?? key['value'];
  return typeof name === 'string' ? name : undefined;
}

/** Reports durations written as strings in time positions and rewrites the ones the grammar understands. */
export const noDurationStringRule: YagniRule = defineYagniRule({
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
    docs: { description: 'Report durations written as strings; durations are plain milliseconds.' },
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

    /** Name under which the callee is imported from a better-effect module, or undefined. */
    const betterEffectImport = (callee: NodeRecord): ImportedName | undefined => {
      const identifier = callee['type'] === 'MemberExpression' ? callee['object'] : callee;
      if (!isRecord(identifier) || identifier['type'] !== 'Identifier') return undefined;
      const entry = imports.get(String(identifier['name']));
      return entry?.source.startsWith('@better-effect/') === true ? entry : undefined;
    };

    /** The callee is the `sleep` of the surrounding op context (destructured or `<ctx>.sleep`). */
    const isContextSleep = (call: NodeRecord, callee: NodeRecord): boolean => {
      const body = opBodyAt(call, names);
      const params = body?.['params'];
      const access = accessOfParam(
        Array.isArray(params) ? (params[0] as unknown) : undefined,
        'sleep',
      );
      if (access === undefined) return false;
      if (access.kind === 'destructured') {
        return callee['type'] === 'Identifier' && callee['name'] === access.name;
      }
      const object = callee['object'];
      const property = callee['property'];
      return (
        callee['type'] === 'MemberExpression' &&
        isRecord(object) &&
        object['name'] === access.name &&
        isRecord(property) &&
        property['name'] === 'sleep'
      );
    };

    const reportTimeKeys = (args: readonly unknown[]): void => {
      for (const argument of args) {
        if (!isRecord(argument) || argument['type'] !== 'ObjectExpression') continue;
        for (const property of argument['properties'] as readonly NodeRecord[]) {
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
        bindings = collectEffectBindings(program as Parameters<typeof collectEffectBindings>[0]);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const callee = call['callee'];
        if (!isRecord(callee)) return;
        checkCall(
          call,
          callee,
          Array.isArray(call['arguments']) ? (call['arguments'] as readonly unknown[]) : [],
        );
      },
    };
  },
});

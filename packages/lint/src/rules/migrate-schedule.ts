import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { durationToMs } from '../kit/duration.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingAutoDescendant } from '../kit/ownership.ts';
import { guideUrl, lookup } from '../mapping.ts';
import { buildRetryOnValueFix, recoverOverRetry } from './migrate-schedule/retry-on-value.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Factor of Effect's exponential schedule when none is given. */
export const EFFECT_DEFAULT_EXPONENTIAL_FACTOR = 2;

type Part = { readonly slot: 'times' | 'delay' | 'policy'; readonly text: string };

function useOf(node: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(node)) return undefined;
  if (node['type'] === 'CallExpression') return useOf(node['callee'], bindings);
  return node['type'] === 'MemberExpression'
    ? resolveEffectMember(asNode(node), bindings)
    : undefined;
}

function isFixedOrScheduleArg(node: NodeRecord, bindings: Bindings): boolean {
  let current: NodeRecord | undefined = parentOf(node);
  if (current?.['type'] === 'Property') current = parentOf(parentOf(current) ?? node);
  if (current?.['type'] !== 'CallExpression') return false;
  const use = useOf(current, bindings);
  return use?.module === 'Effect' && (use.member === 'retry' || use.member === 'repeat');
}

/** Effect `retry` / `repeat` into better-effect options, plus the fake-error retry pattern suggestion. */
export const migrateScheduleRule: YagniRule = defineYagniRule({
  name: 'migrate-schedule',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect retry and repeat with Schedule by retry and repeat options.',
      url: guideUrl('retry'),
    },
    messages: {
      autoRetry: 'Replace this call with `retry(op, { times, delay })`; see `#retry`.',
      autoRepeat: 'Replace this call with `repeat(op, { times, delay })`; see `#retry`.',
      suggestRetryOnValue:
        'Retry on the value with `retryIf` instead of a fake error; see `#retry-on-value`.',
      retryOnValue: 'Turn the check into `retryIf` on the value.',
      manualSchedule: 'This schedule has no automatic migration; see `#retry`.',
      manualRetryUnbounded:
        'Effect retries forever here, better-effect requires a bound; see `#retry`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();

    /** Milliseconds text of a delay argument: a converted duration, or an identifier / member kept as written. */
    const delayText = (node: NodeRecord | undefined): string | undefined => {
      if (node === undefined || node['type'] === 'SpreadElement') return undefined;
      const converted = durationToMs(asNode(node), bindings, context.sourceCode);
      if (converted !== undefined) return converted;
      return node['type'] === 'Identifier' || node['type'] === 'MemberExpression'
        ? context.sourceCode.getText(asNode(node))
        : undefined;
    };

    /** Option part a `Schedule.*` call stands for, or undefined when it has no automatic form. */
    const partOf = (node: unknown): Part | undefined => {
      if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
      const use = useOf(node, bindings);
      const args = node['arguments'] as readonly NodeRecord[];
      if (use?.module !== 'Schedule') return undefined;
      const first = args[0];
      if (use.member === 'recurs' && args.length === 1 && first !== undefined) {
        return first['type'] === 'SpreadElement'
          ? undefined
          : { slot: 'times', text: context.sourceCode.getText(asNode(first)) };
      }
      if (use.member === 'spaced' && args.length === 1) {
        const text = delayText(first);
        return text === undefined ? undefined : { slot: 'delay', text };
      }
      if (use.member === 'exponential' && (args.length === 1 || args.length === 2)) {
        const base = delayText(first);
        const factor = args[1];
        if (base === undefined || (factor !== undefined && factor['type'] === 'SpreadElement')) {
          return undefined;
        }
        const factorText =
          factor === undefined
            ? String(EFFECT_DEFAULT_EXPONENTIAL_FACTOR)
            : context.sourceCode.getText(asNode(factor));
        return {
          slot: 'policy',
          text: `exponential({ base: ${base}, factor: ${factorText}, jitter: false })`,
        };
      }
      return undefined;
    };

    /** Option text pieces (in source order) or undefined when the options are not convertible. */
    const optionParts = (options: NodeRecord): readonly Part[] | undefined => {
      const direct = partOf(options);
      if (direct !== undefined) return [direct];
      if (options['type'] !== 'ObjectExpression') return undefined;
      const parts: Part[] = [];
      for (const property of options['properties'] as readonly NodeRecord[]) {
        const key = property['key'];
        const name = isRecord(key) && property['computed'] !== true ? key['name'] : undefined;
        const value = property['value'];
        if (property['type'] !== 'Property' || !isRecord(value)) return undefined;
        if (name === 'times') {
          parts.push({ slot: 'times', text: context.sourceCode.getText(asNode(value)) });
        } else if (name === 'schedule') {
          const part = partOf(value);
          if (part === undefined) return undefined;
          parts.push(part);
        } else return undefined;
      }
      return parts;
    };

    const migrateCall = (node: NodeRecord, member: 'retry' | 'repeat'): void => {
      const args = node['arguments'] as readonly NodeRecord[];
      const [operand, options] = args;
      const target = asNode(node);
      if (args.length !== 2 || operand === undefined || options === undefined) {
        context.report({ node: target, messageId: 'manualSchedule' });
        return;
      }
      const parts = optionParts(options);
      const slots = parts?.map((part) => part.slot) ?? [];
      if (parts === undefined || new Set(slots).size !== slots.length) {
        context.report({ node: target, messageId: 'manualSchedule' });
        return;
      }
      if (!slots.includes('times') && member === 'retry') {
        context.report({ node: target, messageId: 'manualRetryUnbounded' });
        return;
      }
      if (parts.length === 0) {
        context.report({ node: target, messageId: 'manualSchedule' });
        return;
      }
      const pieces = parts.map((part) =>
        part.slot === 'times'
          ? `times: ${part.text}`
          : part.slot === 'delay'
            ? `delay: ${part.text}`
            : `policy: ${part.text}`,
      );
      const bare = options['type'] !== 'ObjectExpression';
      if (!bare && !slots.includes('delay') && !slots.includes('policy')) pieces.push('delay: 0');
      const text = `${member}(${context.sourceCode.getText(asNode(operand))}, { ${pieces.join(', ')} })`;
      const messageId = member === 'retry' ? 'autoRetry' : 'autoRepeat';
      const pending =
        (operand['type'] === 'CallExpression' && isAutoCallee(operand)) ||
        hasPendingAutoDescendant(asNode(operand), bindings);
      if (pending) {
        context.report({ node: target, messageId });
        return;
      }
      const [start, end] = rangeOf(node);
      context.report({
        node: target,
        messageId,
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
      });
    };

    const isAutoCallee = (call: NodeRecord): boolean => {
      const use = useOf(call, bindings);
      return use !== undefined && lookup(use.module, use.member)?.legacyFix === 'auto';
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const use = useOf(record, bindings);
      if (use?.module === 'Effect' && (use.member === 'retry' || use.member === 'repeat')) {
        migrateCall(record, use.member);
        return;
      }
      if (use?.module === 'Schedule' && use.member === 'fixed') {
        if (!isFixedOrScheduleArg(record, bindings)) {
          context.report({ node, messageId: 'manualSchedule' });
        }
        return;
      }
      const recover = recoverOverRetry(record);
      if (recover === undefined) return;
      const fix = buildRetryOnValueFix(context.sourceCode, recover);
      context.report({
        node,
        messageId: 'suggestRetryOnValue',
        ...(fix === undefined
          ? {}
          : {
              suggest: [
                {
                  messageId: 'retryOnValue',
                  fix: (fixer: Fixer) =>
                    fixer.replaceTextRange([fix.range[0], fix.range[1]], fix.text),
                },
              ],
            }),
      });
    };

    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: checkCall,
    };
  },
});

import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { aliasBase, emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { durationToMs } from '../kit/duration.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { buildRetryOnValueFix, recoverOverRetry } from './migrate-schedule/retry-on-value.ts';
import { DEFAULT_MIN_MS } from './no-suspicious-duration.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Factor of Effect's exponential schedule when none is given. */
export const EFFECT_DEFAULT_EXPONENTIAL_FACTOR = 2;

type Part = { readonly slot: 'times' | 'delay' | 'policy' | 'filter'; readonly text: string };
type Problem = { readonly problem: 'schedule' | 'duration' };

const SCHEDULE_PROBLEM: Problem = { problem: 'schedule' };
const DURATION_PROBLEM: Problem = { problem: 'duration' };

/** Filter written on every migrated `retry`: Effect retries every typed failure when no filter is given. */
export const RETRY_ALL_FAILURES = 'retryOnError: () => true';

/** Policy written for an `Effect.retry` with neither a bound nor a wait: retry without waiting, without a limit. */
export const UNBOUNDED_NO_WAIT_POLICY = 'policy: () => 0';

/** Unit comment written after a small number that was written in milliseconds (read by `no-suspicious-duration`). */
const MS_UNIT_COMMENT = ' /* ms */';

const MILLIS_STRING = /^\d+ millis$/;

/** Core combinators that keep the error type of the op they wrap, so a deadline inside them still reaches `retry`. */
const KEEPS_ERRORS: ReadonlySet<string> = new Set(['map', 'tap', 'provide', 'shield']);

/** Default of the rule option that offers the retry-on-value modernisation as a suggestion. */
export const DEFAULT_MODERNIZE = false;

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
    schema: [
      {
        type: 'object',
        properties: { modernize: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Replace Effect retry and repeat with Schedule by retry and repeat options.',
      url: guideUrl('retry'),
    },
    messages: messagesOf('migrate-schedule'),
  },
  defaultOptions: [{ modernize: DEFAULT_MODERNIZE }],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let modernize = DEFAULT_MODERNIZE;
    let beNames: ReadonlyMap<string, BeName> = new Map();
    let beNamespaces: ReadonlyMap<string, string> = new Map();
    /** Names used but bound nowhere in the file: another rule has just written them and `migrate-imports` still has to import them. */
    let unbound: ReadonlySet<string> = new Set();

    /** Core export a callee names: through the file's import, else an unbound name that is a core combinator of this rule's reading. */
    const coreCallee = (callee: unknown): BeName | undefined => {
      const found = beCallee(callee, beNames, beNamespaces);
      if (found !== undefined) return found;
      if (!isRecord(callee) || callee['type'] !== 'Identifier') return undefined;
      const written = String(callee['name']);
      const name = aliasBase(written) ?? written;
      return unbound.has(written) && (name === 'timeout' || KEEPS_ERRORS.has(name))
        ? { pkg: 'core', name }
        : undefined;
    };

    /**
     * SP-17: true when the retried op can fail with `Timeout`: a core `timeout(op, ms)` without a fallback, possibly
     * inside combinators that keep the error type. An op that is already `idempotent(...)` needs no mark.
     */
    const couldTimeOut = (node: NodeRecord | undefined): boolean => {
      let current: unknown = node;
      while (isRecord(current) && current['type'] === 'CallExpression') {
        const callee = coreCallee(current['callee']);
        if (callee === undefined || callee.pkg !== 'core') return false;
        const args = current['arguments'] as readonly unknown[];
        if (callee.name === 'timeout') return args.length === 2;
        if (!KEEPS_ERRORS.has(callee.name)) return false;
        current = args[0];
      }
      return false;
    };

    /** True when the duration names milliseconds as its unit: `'<n> millis'` or `Duration.millis(<number>)`. */
    const isMillisUnit = (node: NodeRecord): boolean => {
      if (node['type'] === 'Literal') {
        return typeof node['value'] === 'string' && MILLIS_STRING.test(node['value']);
      }
      if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) return false;
      const use = resolveEffectMember(asNode(node['callee']), bindings);
      const [amount] = node['arguments'] as readonly NodeRecord[];
      return (
        use?.module === 'Duration' &&
        use.member === 'millis' &&
        amount?.['type'] === 'Literal' &&
        typeof amount['value'] === 'number'
      );
    };

    /** Converted milliseconds, with the unit comment when the source said millis and the number looks like seconds. */
    const marked = (node: NodeRecord, converted: string): string => {
      const value = Number(converted);
      return isMillisUnit(node) && value > 0 && value < DEFAULT_MIN_MS
        ? `${converted}${MS_UNIT_COMMENT}`
        : converted;
    };

    /** Milliseconds text of a delay argument: a converted duration, or an identifier / member kept as written. */
    const delayText = (node: NodeRecord | undefined): string | undefined => {
      if (node === undefined || node['type'] === 'SpreadElement') return undefined;
      const converted = durationToMs(asNode(node), bindings, context.sourceCode);
      if (converted !== undefined) return marked(node, converted);
      return node['type'] === 'Identifier' || node['type'] === 'MemberExpression'
        ? context.sourceCode.getText(asNode(node))
        : undefined;
    };

    /** Option part a `Schedule.*` call stands for, or the reason it has none. */
    const partOf = (node: unknown): Part | Problem => {
      if (!isRecord(node) || node['type'] !== 'CallExpression') return SCHEDULE_PROBLEM;
      const use = useOf(node, bindings);
      const args = node['arguments'] as readonly NodeRecord[];
      if (use?.module !== 'Schedule') return SCHEDULE_PROBLEM;
      const first = args[0];
      if (use.member === 'recurs' && args.length === 1 && first !== undefined) {
        return first['type'] === 'SpreadElement'
          ? SCHEDULE_PROBLEM
          : { slot: 'times', text: context.sourceCode.getText(asNode(first)) };
      }
      if (use.member === 'spaced' && args.length === 1) {
        const text = delayText(first);
        return text === undefined ? DURATION_PROBLEM : { slot: 'delay', text };
      }
      if (use.member === 'exponential' && (args.length === 1 || args.length === 2)) {
        const base = delayText(first);
        const factor = args[1];
        if (base === undefined) return DURATION_PROBLEM;
        if (factor !== undefined && factor['type'] === 'SpreadElement') return SCHEDULE_PROBLEM;
        const factorText =
          factor === undefined
            ? String(EFFECT_DEFAULT_EXPONENTIAL_FACTOR)
            : context.sourceCode.getText(asNode(factor));
        return {
          slot: 'policy',
          text: `${emittedName(context.sourceCode, 'exponential')}({ base: ${base}, factor: ${factorText} })`,
        };
      }
      return SCHEDULE_PROBLEM;
    };

    /** Option text pieces (in source order), or the reason the options are not convertible. */
    const optionParts = (options: NodeRecord): readonly Part[] | Problem => {
      if (options['type'] !== 'ObjectExpression') {
        const direct = partOf(options);
        return 'problem' in direct ? direct : [direct];
      }
      const parts: Part[] = [];
      for (const property of options['properties'] as readonly NodeRecord[]) {
        const key = property['key'];
        const name = isRecord(key) && property['computed'] !== true ? key['name'] : undefined;
        const value = property['value'];
        if (property['type'] !== 'Property' || !isRecord(value)) return SCHEDULE_PROBLEM;
        if (name === 'times') {
          parts.push({ slot: 'times', text: context.sourceCode.getText(asNode(value)) });
        } else if (name === 'schedule') {
          const part = partOf(value);
          if ('problem' in part) return part;
          parts.push(part);
        } else if (name === 'while') {
          parts.push({ slot: 'filter', text: context.sourceCode.getText(asNode(value)) });
        } else return SCHEDULE_PROBLEM;
      }
      return parts;
    };

    /** Option entries of the new call: the old parts, a bound for `retry`, and `retryOnError` for `retry`. */
    const entriesOf = (parts: readonly Part[], member: 'retry' | 'repeat'): readonly string[] => {
      const bounded = parts.some((part) => part.slot === 'times' || part.slot === 'policy');
      const entries = parts.map((part) =>
        part.slot === 'delay' && member === 'retry' && !bounded
          ? `policy: () => ${part.text}`
          : `${part.slot === 'filter' ? 'retryOnError' : part.slot}: ${part.text}`,
      );
      if (member === 'retry') {
        const waits = parts.some((part) => part.slot === 'delay');
        if (!bounded && !waits) entries.push(UNBOUNDED_NO_WAIT_POLICY);
        if (!parts.some((part) => part.slot === 'filter')) entries.push(RETRY_ALL_FAILURES);
      }
      return entries;
    };

    const migrateCall = (node: NodeRecord, member: 'retry' | 'repeat'): void => {
      const args = node['arguments'] as readonly NodeRecord[];
      const [operand, options] = args;
      const target = asNode(node);
      const parts = options === undefined ? SCHEDULE_PROBLEM : optionParts(options);
      if (args.length !== 2 || operand === undefined || 'problem' in parts) {
        const duration = 'problem' in parts && parts.problem === 'duration';
        context.report({
          node: target,
          messageId: duration ? 'fallbackDuration' : 'fallbackSchedule',
        });
        return;
      }
      const filtered = parts.some((part) => part.slot === 'filter');
      if (filtered && (member !== 'retry' || !parts.some((part) => part.slot === 'times'))) {
        context.report({ node: target, messageId: 'fallbackSchedule' });
        return;
      }
      const slots = parts.map((part) => part.slot);
      if (new Set(slots).size !== slots.length) {
        context.report({ node: target, messageId: 'fallbackSchedule' });
        return;
      }
      const marked = member === 'retry' && couldTimeOut(operand);
      const operandText = context.sourceCode.getText(asNode(operand));
      const emitted = (name: string): string => emittedName(context.sourceCode, name);
      const text = `${emitted(member)}(${marked ? `${emitted('idempotent')}(${operandText})` : operandText}, { ${entriesOf(parts, member).join(', ')} })`;
      if (hasPendingInnerUse(asNode(operand), bindings, true)) {
        context.report({
          node: target,
          messageId: member === 'retry' ? 'autoRetry' : 'autoRepeat',
        });
        return;
      }
      const messageId = !marked
        ? member === 'retry'
          ? 'autoRetry'
          : 'autoRepeat'
        : 'autoRetryIdempotent';
      const [start, end] = rangeOf(node);
      context.report({
        node: target,
        messageId,
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
      });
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
          context.report({ node, messageId: 'fallbackSchedule' });
        }
        return;
      }
      const recover = modernize ? recoverOverRetry(record) : undefined;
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
      before(): void {
        const [options] = readOptions<readonly [{ readonly modernize: boolean }]>(context, [
          { modernize: DEFAULT_MODERNIZE },
        ]);
        modernize = options.modernize;
      },
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
        beNames = betterEffectNames(program);
        beNamespaces = betterEffectNamespaces(program);
        unbound = new Set(
          (context.sourceCode.scopeManager.globalScope?.through ?? []).map(
            (reference) => reference.identifier.name,
          ),
        );
      },
      CallExpression: checkCall,
    };
  },
});

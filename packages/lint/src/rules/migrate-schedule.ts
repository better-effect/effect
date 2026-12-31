import type { Context, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { aliasBase, emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, parentOf, rangeOf, nodesOf } from '../kit/ast.ts';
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
import { guideURL } from '../mapping.ts';
import { classRetryText, predicateLabel } from './migrate-schedule/retry-classes.ts';
import { buildRetryOnValueFix, recoverOverRetry } from './migrate-schedule/retry-on-value.ts';
import { DEFAULT_MIN_MS } from './no-suspicious-duration.ts';
import { listOf, isProgramNode } from '../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export const EFFECT_DEFAULT_EXPONENTIAL_FACTOR = 2;

type RetriedMember = 'retry' | 'repeat';
interface Part {
  readonly slot: 'times' | 'delay' | 'policy' | 'filter';
  readonly text: string;
  readonly predicate?: NodeRecord;
}
interface Problem {
  readonly problem: 'schedule' | 'duration';
}

const SCHEDULE_PROBLEM: Problem = Object.freeze({ problem: 'schedule' });
const DURATION_PROBLEM: Problem = Object.freeze({ problem: 'duration' });

export const RETRY_ALL_FAILURES = 'retryOnError: () => true';

export const UNBOUNDED_NO_WAIT_POLICY = 'policy: () => 0';

const MS_UNIT_COMMENT = ' /* ms */';

const MILLIS_STRING = Object.freeze(/^\d+ millis$/);

const KEEPS_ERRORS: ReadonlySet<string> = new Set(['map', 'tap', 'provide', 'shield']);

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
  return retriedMember(useOf(current, bindings)) !== undefined;
}

function retriedMember(use: EffectMember | undefined): RetriedMember | undefined {
  if (use?.module !== 'Effect') return undefined;
  return use.member === 'retry' || use.member === 'repeat' ? use.member : undefined;
}

interface ScheduleFile {
  readonly context: Context;
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  readonly beNames: ReadonlyMap<string, BeName>;
  readonly beNamespaces: ReadonlyMap<string, string>;
  readonly unbound: ReadonlySet<string>;
}

function sourceText(file: ScheduleFile, node: NodeRecord): string {
  return file.sourceCode.getText(asNode(node));
}

function coreCallee(callee: unknown, file: ScheduleFile): BeName | undefined {
  const found = beCallee(callee, file.beNames, file.beNamespaces);
  if (found !== undefined) return found;
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return undefined;
  const written = String(callee['name']);
  const name = aliasBase(written) ?? written;
  return file.unbound.has(written) && (name === 'timeout' || KEEPS_ERRORS.has(name))
    ? { pkg: 'core', name }
    : undefined;
}

function couldTimeOut(node: NodeRecord | undefined, file: ScheduleFile): boolean {
  let current: unknown = node;
  while (isRecord(current) && current['type'] === 'CallExpression') {
    const callee = coreCallee(current['callee'], file);
    if (callee?.pkg !== 'core') return false;
    const args = listOf(current['arguments']);
    if (callee.name === 'timeout') return args.length === 2;
    if (!KEEPS_ERRORS.has(callee.name)) return false;
    current = args[0];
  }
  return false;
}

function isMillisUnit(node: NodeRecord, bindings: Bindings): boolean {
  if (node['type'] === 'Literal') {
    return typeof node['value'] === 'string' && MILLIS_STRING.test(node['value']);
  }
  if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) return false;
  const use = resolveEffectMember(asNode(node['callee']), bindings);
  const [amount] = nodesOf(node['arguments']);
  return (
    use?.module === 'Duration' &&
    use.member === 'millis' &&
    amount?.['type'] === 'Literal' &&
    typeof amount['value'] === 'number'
  );
}

function marked(node: NodeRecord, converted: string, bindings: Bindings): string {
  const value = Number(converted);
  return isMillisUnit(node, bindings) && value > 0 && value < DEFAULT_MIN_MS
    ? `${converted}${MS_UNIT_COMMENT}`
    : converted;
}

function delayText(node: NodeRecord | undefined, file: ScheduleFile): string | undefined {
  if (node === undefined || node['type'] === 'SpreadElement') return undefined;
  const converted = durationToMs(asNode(node), file.bindings, file.sourceCode);
  if (converted !== undefined) return marked(node, converted, file.bindings);
  return node['type'] === 'Identifier' || node['type'] === 'MemberExpression'
    ? sourceText(file, node)
    : undefined;
}

function recursPart(args: readonly NodeRecord[], file: ScheduleFile): Part | Problem {
  const first = args[0];
  if (args.length !== 1 || first === undefined || first['type'] === 'SpreadElement') {
    return SCHEDULE_PROBLEM;
  }
  return { slot: 'times', text: sourceText(file, first) };
}

function spacedPart(args: readonly NodeRecord[], file: ScheduleFile): Part | Problem {
  if (args.length !== 1) return SCHEDULE_PROBLEM;
  const text = delayText(args[0], file);
  return text === undefined ? DURATION_PROBLEM : { slot: 'delay', text };
}

function exponentialPart(args: readonly NodeRecord[], file: ScheduleFile): Part | Problem {
  if (args.length !== 1 && args.length !== 2) return SCHEDULE_PROBLEM;
  const base = delayText(args[0], file);
  const factor = args[1];
  if (base === undefined) return DURATION_PROBLEM;
  if (factor?.['type'] === 'SpreadElement') return SCHEDULE_PROBLEM;
  const factorText =
    factor === undefined ? String(EFFECT_DEFAULT_EXPONENTIAL_FACTOR) : sourceText(file, factor);
  return {
    slot: 'policy',
    text: `${emittedName(file.sourceCode, 'exponential')}({ base: ${base}, factor: ${factorText} })`,
  };
}

const SCHEDULE_PARTS: ReadonlyMap<
  string,
  (args: readonly NodeRecord[], file: ScheduleFile) => Part | Problem
> = new Map([
  ['recurs', recursPart],
  ['spaced', spacedPart],
  ['exponential', exponentialPart],
]);

function partOf(node: unknown, file: ScheduleFile): Part | Problem {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return SCHEDULE_PROBLEM;
  const use = useOf(node, file.bindings);
  if (use?.module !== 'Schedule') return SCHEDULE_PROBLEM;
  const build = SCHEDULE_PARTS.get(use.member);
  return build === undefined ? SCHEDULE_PROBLEM : build(nodesOf(node['arguments']), file);
}

interface PlainEntry {
  readonly name: unknown;
  readonly value: NodeRecord;
}

function plainEntry(property: NodeRecord): PlainEntry | undefined {
  if (property['type'] !== 'Property' || property['computed'] === true) return undefined;
  if (property['method'] === true || property['kind'] !== 'init') return undefined;
  const key = property['key'];
  const value = property['value'];
  return isRecord(key) && isRecord(value) ? { name: key['name'], value } : undefined;
}

const FUNCTION_VALUES: ReadonlySet<unknown> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

function timesPart(value: NodeRecord, file: ScheduleFile): Part | Problem {
  return FUNCTION_VALUES.has(value['type'])
    ? SCHEDULE_PROBLEM
    : { slot: 'times', text: sourceText(file, value) };
}

function entryPart(property: NodeRecord, file: ScheduleFile): Part | Problem {
  const entry = plainEntry(property);
  if (entry === undefined) return SCHEDULE_PROBLEM;
  if (entry.name === 'times') return timesPart(entry.value, file);
  if (entry.name === 'schedule') return partOf(entry.value, file);
  return entry.name === 'while'
    ? { slot: 'filter', text: sourceText(file, entry.value), predicate: entry.value }
    : SCHEDULE_PROBLEM;
}

function optionParts(options: NodeRecord, file: ScheduleFile): readonly Part[] | Problem {
  if (options['type'] !== 'ObjectExpression') {
    const direct = partOf(options, file);
    return 'problem' in direct ? direct : [direct];
  }
  const parts: Part[] = [];
  for (const property of nodesOf(options['properties'])) {
    const part = entryPart(property, file);
    if ('problem' in part) return part;
    parts.push(part);
  }
  return parts;
}

function entriesOf(parts: readonly Part[], member: RetriedMember): readonly string[] {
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
}

function slotsFit(parts: readonly Part[], member: RetriedMember): boolean {
  const filtered = parts.some((part) => part.slot === 'filter');
  if (filtered && (member !== 'retry' || !parts.some((part) => part.slot === 'times'))) {
    return false;
  }
  const slots = parts.map((part) => part.slot);
  return new Set(slots).size === slots.length;
}

interface Convertible {
  readonly operand: NodeRecord;
  readonly parts: readonly Part[];
}

interface Fallback {
  readonly messageId: 'fallbackDuration' | 'fallbackPredicate' | 'fallbackSchedule';
  readonly data?: Readonly<Record<string, string>>;
}

const SCHEDULE_FALLBACK: Fallback = Object.freeze({ messageId: 'fallbackSchedule' });
const DURATION_FALLBACK: Fallback = Object.freeze({ messageId: 'fallbackDuration' });

function classFiltered(parts: readonly Part[], file: ScheduleFile): readonly Part[] | Fallback {
  const decided: Part[] = [];
  for (const part of parts) {
    const { predicate } = part;
    const text = predicate === undefined ? part.text : classRetryText(file, predicate);
    if (text === undefined) {
      return { messageId: 'fallbackPredicate', data: { predicate: predicateLabel(part.text) } };
    }
    decided.push({ ...part, text });
  }
  return decided;
}

function convertible(
  args: readonly NodeRecord[],
  member: RetriedMember,
  file: ScheduleFile,
): Convertible | Fallback {
  const [operand, options] = args;
  const parts = options === undefined ? SCHEDULE_PROBLEM : optionParts(options, file);
  if ('problem' in parts) {
    return parts.problem === 'duration' ? DURATION_FALLBACK : SCHEDULE_FALLBACK;
  }
  if (args.length !== 2 || operand === undefined || !slotsFit(parts, member)) {
    return SCHEDULE_FALLBACK;
  }
  const decided = classFiltered(parts, file);
  return 'messageId' in decided ? decided : { operand, parts: decided };
}

function migratedCallText(
  file: ScheduleFile,
  member: RetriedMember,
  call: Convertible,
  idempotent: boolean,
): string {
  const operandText = sourceText(file, call.operand);
  const emitted = (name: string): string => emittedName(file.sourceCode, name);
  const operand = idempotent ? `${emitted('idempotent')}(${operandText})` : operandText;
  return `${emitted(member)}(${operand}, { ${entriesOf(call.parts, member).join(', ')} })`;
}

function migrateCall(
  context: Context,
  file: ScheduleFile,
  node: NodeRecord,
  member: RetriedMember,
): void {
  const target = asNode(node);
  const call = convertible(nodesOf(node['arguments']), member, file);
  if ('messageId' in call) {
    context.report({ node: target, ...call });
    return;
  }
  const idempotent = member === 'retry' && couldTimeOut(call.operand, file);
  const text = migratedCallText(file, member, call, idempotent);
  const plain = member === 'retry' ? 'autoRetry' : 'autoRepeat';
  if (hasPendingInnerUse(asNode(call.operand), file.bindings, true)) {
    context.report({ node: target, messageId: plain });
    return;
  }
  const [start, end] = rangeOf(node);
  context.report({
    node: target,
    messageId: idempotent ? 'autoRetryIdempotent' : plain,
    fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
  });
}

function reportRetryOnValue(context: Context, file: ScheduleFile, node: Node): void {
  const recover = recoverOverRetry(asRecord(node));
  if (recover === undefined) return;
  const fix = buildRetryOnValueFix(file.sourceCode, recover);
  context.report({
    node,
    messageId: 'suggestRetryOnValue',
    ...(fix === undefined
      ? {}
      : {
          suggest: [
            {
              messageId: 'retryOnValue',
              fix: (fixer: Fixer) => fixer.replaceTextRange([fix.range[0], fix.range[1]], fix.text),
            },
          ],
        }),
  });
}

function isScheduleFixed(use: EffectMember | undefined): boolean {
  return use?.module === 'Schedule' && use.member === 'fixed';
}

function checkCall(context: Context, file: ScheduleFile, modernize: boolean, node: Node): void {
  const record = asRecord(node);
  const use = useOf(record, file.bindings);
  const member = retriedMember(use);
  if (member !== undefined) {
    migrateCall(context, file, record, member);
    return;
  }
  if (isScheduleFixed(use)) {
    if (!isFixedOrScheduleArg(record, file.bindings)) {
      context.report({ node, messageId: 'fallbackSchedule' });
    }
    return;
  }
  if (modernize) reportRetryOnValue(context, file, node);
}

export const migrateScheduleRule: YagniRule = Object.freeze(
  defineYagniRule({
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
        url: guideURL('retry'),
      },
    },
    createOnce: (context) => {
      let modernize = DEFAULT_MODERNIZE;
      let file: ScheduleFile | undefined;
      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly modernize: boolean }]>(context, [
            { modernize: DEFAULT_MODERNIZE },
          ]);
          modernize = options.modernize;
        },
        Program(program: Node): void {
          if (!isProgramNode(program)) return;
          file = {
            context,
            sourceCode: context.sourceCode,
            bindings: collectBindingsWithGlobals(context.sourceCode, program),
            beNames: betterEffectNames(program),
            beNamespaces: betterEffectNamespaces(program),
            unbound: new Set(
              (context.sourceCode.scopeManager.globalScope?.through ?? []).map(
                (reference) => reference.identifier.name,
              ),
            ),
          };
        },
        CallExpression(node: Node): void {
          if (file !== undefined) checkCall(context, file, modernize, node);
        },
      };
    },
  }),
);

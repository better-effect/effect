import type { Fixer, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, rangeOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { durationToMs, templateToMs } from '../kit/duration.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { emittedName, isEmitted } from '../kit/emitted-names.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { isProgramNode } from '../kit/node-guards.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { getTypedServices } from '../kit/typed.ts';
import { guideURL } from '../mapping.ts';
import { isForkCall, planFork } from './migrate-concurrency/fork.ts';
import { planOptions } from './migrate-concurrency/options.ts';
import { planGate } from './migrate-concurrency/gate.ts';
import { reportObservable } from './migrate-concurrency/observable-report.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const SPREAD_METHODS: ReadonlySet<string> = new Set(['values', 'keys', 'entries']);
const SPREAD_CONSTRUCTORS: ReadonlySet<string> = new Set(['Set', 'Map']);
const SIMPLE_RECEIVERS: ReadonlySet<string> = new Set([
  'Identifier',
  'MemberExpression',
  'CallExpression',
  'ArrayExpression',
  'ThisExpression',
]);
const NON_ARRAY_ITERABLE = Object.freeze(
  /^(Readonly)?(Set|Map)<|^(Iterable|IterableIterator|Generator|MapIterator|SetIterator|ArrayIterator)</,
);

function isSpreadConstruction(node: NodeRecord): boolean {
  const callee = node['callee'];
  return (
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    typeof callee['name'] === 'string' &&
    SPREAD_CONSTRUCTORS.has(callee['name'])
  );
}

function isSpreadMethodCall(node: NodeRecord): boolean {
  const callee = node['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
    return false;
  }
  const property = callee['property'];
  return isRecord(property) && typeof property['name'] === 'string'
    ? SPREAD_METHODS.has(property['name'])
    : false;
}

function isSyntacticNonArray(node: NodeRecord): boolean {
  if (node['type'] === 'NewExpression') return isSpreadConstruction(node);
  return node['type'] === 'CallExpression' && isSpreadMethodCall(node);
}

function receiverText(sourceCode: SourceCode, node: NodeRecord, spread: boolean): string {
  const text = sourceCode.getText(asNode(node));
  if (spread) return `[...${text}]`;
  return SIMPLE_RECEIVERS.has(String(node['type'])) ? text : `(${text})`;
}

function resolveCallee(call: NodeRecord, bindings: Bindings): EffectMember | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function propertyNamed(object: NodeRecord, name: string): NodeRecord | undefined {
  if (object['type'] !== 'ObjectExpression') return undefined;
  for (const property of nodesOf(object['properties'])) {
    const key = property['key'];
    if (
      property['type'] === 'Property' &&
      property['computed'] !== true &&
      isRecord(key) &&
      key['name'] === name
    ) {
      return property;
    }
  }
  return undefined;
}

function isMigratedOpCall(body: NodeRecord): boolean {
  const outer = body['callee'];
  return (
    isRecord(outer) &&
    outer['type'] === 'CallExpression' &&
    isRecord(outer['callee']) &&
    outer['callee']['type'] === 'Identifier' &&
    isEmitted(outer['callee']['name'], 'op')
  );
}

function succeedValueOf(body: NodeRecord, bindings: Bindings): NodeRecord | undefined {
  const use = resolveCallee(body, bindings);
  const args = nodesOf(body['arguments']);
  const value = args[0];
  if (use?.module !== 'Effect' || use.member !== 'succeed' || args.length !== 1) return undefined;
  return value === undefined || value['type'] === 'SpreadElement' ? undefined : value;
}

function succeedFallbackText(
  sourceCode: SourceCode,
  fn: NodeRecord,
  bindings: Bindings,
): string | undefined {
  if (fn['type'] !== 'ArrowFunctionExpression' || fn['expression'] !== true) return undefined;
  const body = fn['body'];
  if (!isRecord(body) || body['type'] !== 'CallExpression') return undefined;
  if (isMigratedOpCall(body)) return sourceCode.getText(asNode(fn));
  const value = succeedValueOf(body, bindings);
  if (value === undefined) return undefined;
  const valueText = sourceCode.getText(asNode(value));
  const valueExpression = value['type'] === 'ObjectExpression' ? `(${valueText})` : valueText;
  const text = `${emittedName(sourceCode, 'op')}()(async () => ${valueExpression})`;
  const [fnStart] = rangeOf(fn);
  const [bodyStart, bodyEnd] = rangeOf(body);
  const [, fnEnd] = rangeOf(fn);
  const source = sourceCode.getText(asNode(fn));
  return `${source.slice(0, bodyStart - fnStart)}${text}${source.slice(bodyEnd - fnStart, fnEnd - fnStart)}`;
}

function allOperands(
  args: readonly NodeRecord[],
  isForEach: boolean,
):
  | {
      readonly source: NodeRecord;
      readonly mapper: NodeRecord | undefined;
      readonly options: NodeRecord | undefined;
    }
  | undefined {
  const [source, mapper, options] = isForEach ? args : [args[0], undefined, args[1]];
  const arity = isForEach ? [2, 3] : [1, 2];
  if (
    !arity.includes(args.length) ||
    args.some((arg) => arg['type'] === 'SpreadElement') ||
    source === undefined ||
    (isForEach && mapper === undefined)
  ) {
    return undefined;
  }
  return { source, mapper, options };
}

function optionDurationMs(
  durationValue: unknown,
  bindings: Bindings,
  code: SourceCode,
): string | undefined {
  if (!isRecord(durationValue)) return undefined;
  const direct = durationToMs(asNode(durationValue), bindings, code);
  if (direct !== undefined) return direct;
  return durationValue['type'] === 'TemplateLiteral'
    ? templateToMs(durationValue, code)
    : undefined;
}

function timeoutOrElseOperands(
  args: readonly NodeRecord[],
  bindings: Bindings,
  code: SourceCode,
): { readonly operand: NodeRecord; readonly orElse: NodeRecord; readonly ms: string } | undefined {
  const [operand, options] = args;
  if (
    args.length !== 2 ||
    operand === undefined ||
    options === undefined ||
    nodesOf(options['properties']).length !== 2
  ) {
    return undefined;
  }
  const orElseValue = propertyNamed(options, 'orElse')?.['value'];
  const ms = optionDurationMs(propertyNamed(options, 'duration')?.['value'], bindings, code);
  return isRecord(orElseValue) && ms !== undefined
    ? { operand, orElse: orElseValue, ms }
    : undefined;
}

const createMigrateConcurrencyRule = (): YagniRule =>
  defineYagniRule({
    name: 'migrate-concurrency',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description:
          'Replace Effect forEach, all, race, timeout and fork with all, any, timeout and scope.',
        url: guideURL('concurrency'),
      },
    },
    createOnce: (context) => {
      let bindings: Bindings = new Map();
      let consumed = new WeakSet<object>();

      const replaceCall = (node: NodeRecord, text: string) => (fixer: Fixer) =>
        fixer.replaceTextRange(span(node), text);

      const isTypedNonArray = (operand: NodeRecord): boolean => {
        const services = getTypedServices(context);
        if (services === undefined) return false;
        const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(operand)));
        return NON_ARRAY_ITERABLE.test(services.checker.typeToString(type));
      };

      const fallback = (node: Node, messageId: string): void => {
        context.report({ node, messageId });
      };
      const pending = (node: NodeRecord, parts: readonly NodeRecord[]): boolean => {
        if (!parts.some((part) => hasPendingInnerUse(asNode(part), bindings, true))) return false;
        context.report({ node: asNode(node), messageId: 'pendingInner' });
        return true;
      };

      const migrateAll = (node: NodeRecord, member: string): void => {
        const code = context.sourceCode;
        const args = nodesOf(node['arguments']);
        const isForEach = member === 'forEach';
        const operands = allOperands(args, isForEach);
        if (operands === undefined) {
          fallback(asNode(node), 'fallbackConcurrency');
          return;
        }
        const { source, mapper, options } = operands;
        const plan = planOptions(code, options);
        if (plan.kind === 'manual') {
          fallback(asNode(node), 'fallbackConcurrency');
          return;
        }
        if (pending(node, args)) return;
        const spread = isForEach && (isSyntacticNonArray(source) || isTypedNonArray(source));
        const sourceText = isForEach
          ? `${receiverText(code, source, spread)}.map(${code.getText(asNode(mapper ?? source))})`
          : code.getText(asNode(source));
        const inner = `${emittedName(code, 'all')}(${sourceText}, ${plan.text})`;
        context.report({
          node: asNode(node),
          messageId: 'autoAll',
          fix: replaceCall(
            node,
            plan.discard ? `${emittedName(code, 'map')}(${inner}, () => undefined)` : inner,
          ),
        });
      };

      const migrateRace = (node: NodeRecord, member: string): void => {
        const code = context.sourceCode;
        const args = nodesOf(node['arguments']);
        const wanted = member === 'race' ? 2 : 1;
        if (args.length !== wanted || args.some((arg) => arg['type'] === 'SpreadElement')) {
          fallback(asNode(node), 'fallbackConcurrency');
          return;
        }
        if (pending(node, args)) return;
        const list = args.map((arg) => code.getText(asNode(arg)));
        const text =
          member === 'race'
            ? `${emittedName(code, 'any')}([${list.join(', ')}])`
            : `${emittedName(code, 'any')}(${list.join('')})`;
        context.report({ node: asNode(node), messageId: 'autoAny', fix: replaceCall(node, text) });
      };

      const reportTimeout = (node: NodeRecord, operand: NodeRecord, rest: string): void => {
        const code = context.sourceCode;
        context.report({
          node: asNode(node),
          messageId: 'autoTimeout',
          fix: replaceCall(
            node,
            `${emittedName(code, 'timeout')}(${code.getText(asNode(operand))}, ${rest})`,
          ),
        });
      };

      const migrateTimeout = (node: NodeRecord): void => {
        const code = context.sourceCode;
        const args = nodesOf(node['arguments']);
        const [operand, duration] = args;
        const ms =
          duration === undefined ? undefined : durationToMs(asNode(duration), bindings, code);
        if (args.length !== 2 || operand === undefined || ms === undefined) {
          fallback(asNode(node), 'fallbackTimeoutShape');
          return;
        }
        if (pending(node, [operand])) return;
        reportTimeout(node, operand, ms);
      };

      const migrateTimeoutOrElse = (node: NodeRecord): void => {
        const code = context.sourceCode;
        const operands = timeoutOrElseOperands(nodesOf(node['arguments']), bindings, code);
        if (operands === undefined) {
          fallback(asNode(node), 'fallbackTimeoutShape');
          return;
        }
        const { operand, orElse, ms } = operands;
        const value = succeedFallbackText(code, orElse, bindings);
        if (value === undefined) {
          fallback(asNode(node), 'fallbackTimeoutFallback');
          return;
        }
        if (pending(node, [operand])) return;
        reportTimeout(node, operand, `${ms}, { orElse: ${value} }`);
      };

      const migrateFork = (node: NodeRecord): void => {
        const plan = planFork({ sourceCode: context.sourceCode, bindings, consumed }, node);
        if (plan === undefined) {
          fallback(asNode(node), 'fallbackFiber');
          return;
        }
        context.report({
          node: asNode(node),
          messageId: 'autoScope',
          fix: (fixer: Fixer) => fixer.replaceTextRange([plan.range[0], plan.range[1]], plan.text),
        });
      };

      const migrateEffectMember = (record: NodeRecord, member: string): void => {
        if (isForkCall(record, bindings)) migrateFork(record);
        else if (member === 'forEach' || member === 'all') migrateAll(record, member);
        else if (member === 'race' || member === 'raceAll') migrateRace(record, member);
        else if (member === 'timeout') migrateTimeout(record);
        else if (member === 'timeoutOrElse') migrateTimeoutOrElse(record);
      };

      const migrateGate = (record: NodeRecord): boolean => {
        const plan = planGate({ sourceCode: context.sourceCode, bindings }, record);
        if (plan === undefined) return false;
        if (plan.kind === 'manual') {
          context.report({
            node: asNode(record),
            messageId: 'manualGate',
            data: { name: plan.name, reason: plan.reason },
          });
          return true;
        }
        if (plan.kind === 'pending-import') {
          context.report({ node: asNode(record), messageId: 'pendingGateImport' });
          return true;
        }
        if (plan.kind === 'pending') {
          context.report({ node: asNode(record), messageId: 'pendingInner' });
          return true;
        }
        context.report({
          node: asNode(record),
          messageId: 'autoGate',
          fix: (fixer: Fixer) =>
            plan.edits.map((edit) => fixer.replaceTextRange(toFixRange(edit.range), edit.text)),
        });
        return true;
      };

      const toFixRange = (range: readonly [number, number]): [number, number] => [
        range[0],
        range[1],
      ];

      const check = (node: Node): void => {
        const record = asRecord(node);
        if (migrateGate(record) || reportObservable(context, bindings, record)) return;
        const use = resolveCallee(record, bindings);
        if (use === undefined) return;
        if (use.module === 'Fiber') {
          if (!consumed.has(record)) fallback(node, 'fallbackFiber');
          return;
        }
        if (use.module === 'Effect') migrateEffectMember(record, use.member);
      };

      return {
        Program(program: Node): void {
          consumed = new WeakSet<object>();
          if (isProgramNode(program)) {
            bindings = collectBindingsWithGlobals(context.sourceCode, program);
          }
        },
        CallExpression: check,
      };
    },
  });

export const migrateConcurrencyRule: YagniRule = Object.freeze(createMigrateConcurrencyRule());

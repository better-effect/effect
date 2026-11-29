import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { durationToMs } from '../kit/duration.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingAutoDescendant } from '../kit/ownership.ts';
import { getTypedServices } from '../kit/typed.ts';
import { guideUrl } from '../mapping.ts';
import { planOptions } from './migrate-concurrency/options.ts';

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
/** Printed type names that are iterable but have no `.map`. */
const NON_ARRAY_ITERABLE =
  /^(Readonly)?(Set|Map)<|^(Iterable|IterableIterator|Generator|MapIterator|SetIterator|ArrayIterator)</;

/** True when the expression is, by syntax alone, a `new Set(..)`, `new Map(..)` or a `.values()` style call. */
function isSyntacticNonArray(node: NodeRecord): boolean {
  if (node['type'] === 'NewExpression') {
    const callee = node['callee'];
    return (
      isRecord(callee) &&
      callee['type'] === 'Identifier' &&
      typeof callee['name'] === 'string' &&
      SPREAD_CONSTRUCTORS.has(callee['name'])
    );
  }
  if (node['type'] !== 'CallExpression') return false;
  const callee = node['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
    return false;
  }
  const property = callee['property'];
  return isRecord(property) && typeof property['name'] === 'string'
    ? SPREAD_METHODS.has(property['name'])
    : false;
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
  for (const property of object['properties'] as readonly NodeRecord[]) {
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

/** Text of an `orElse` function whose body is `Effect.succeed(v)`, rewritten to return `v`; undefined otherwise. */
function succeedFallbackText(
  sourceCode: SourceCode,
  fn: NodeRecord,
  bindings: Bindings,
): string | undefined {
  if (fn['type'] !== 'ArrowFunctionExpression' || fn['expression'] !== true) return undefined;
  const body = fn['body'];
  if (!isRecord(body) || body['type'] !== 'CallExpression') return undefined;
  const use = resolveCallee(body, bindings);
  const args = body['arguments'] as readonly NodeRecord[];
  const value = args[0];
  if (use?.module !== 'Effect' || use.member !== 'succeed' || args.length !== 1) return undefined;
  if (value === undefined || value['type'] === 'SpreadElement') return undefined;
  const valueText = sourceCode.getText(asNode(value));
  const text = value['type'] === 'ObjectExpression' ? `(${valueText})` : valueText;
  const [fnStart] = rangeOf(fn);
  const [bodyStart, bodyEnd] = rangeOf(body);
  const [, fnEnd] = rangeOf(fn);
  const source = sourceCode.getText(asNode(fn));
  return `${source.slice(0, bodyStart - fnStart)}${text}${source.slice(bodyEnd - fnStart, fnEnd - fnStart)}`;
}

/** Rewrites Effect concurrency (forEach, all, race, timeout) into better-effect `all`, `race` and `timeout`. */
export const migrateConcurrencyRule: YagniRule = defineYagniRule({
  name: 'migrate-concurrency',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect forEach, all, race and timeout with all, race and timeout.',
      url: guideUrl('concurrency'),
    },
    messages: {
      autoAll: 'Replace this call with `all`; see `#concurrency`.',
      autoRace: 'Replace this call with `race`; see `#concurrency`.',
      autoTimeoutOrElse: 'Replace this call with `timeout(op, ms, { orElse })`; see `#timeout`.',
      suggestTimeout: 'The failure type becomes `Timeout`; see `#timeout`.',
      timeout: 'Rewrite into `timeout(op, ms)`.',
      suggestSpreadIterable: 'The iterable is not an array; spread it before `.map`.',
      spreadIterable: 'Spread the iterable into an array before `.map`.',
      manualConcurrency: 'This concurrency form has no automatic migration; see `#concurrency`.',
      manualFork: 'Use `scope` and `s.spawn` instead of fibers; see `#concurrency`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();

    const replaceCall = (node: NodeRecord, text: string) => (fixer: Fixer) =>
      fixer.replaceTextRange([...rangeOf(node)] as [number, number], text);

    const isTypedNonArray = (operand: NodeRecord): boolean => {
      const services = getTypedServices(context);
      if (services === undefined) return false;
      try {
        const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(operand)));
        return NON_ARRAY_ITERABLE.test(services.checker.typeToString(type));
      } catch {
        return false;
      }
    };

    const manual = (node: Node): void => {
      context.report({ node, messageId: 'manualConcurrency' });
    };

    const migrateAll = (node: NodeRecord, member: string): void => {
      const code = context.sourceCode;
      const args = node['arguments'] as readonly NodeRecord[];
      const isForEach = member === 'forEach';
      const [source, mapper, options] = isForEach ? args : [args[0], undefined, args[1]];
      const arity = isForEach ? [2, 3] : [1, 2];
      if (
        !arity.includes(args.length) ||
        args.some((arg) => arg['type'] === 'SpreadElement') ||
        source === undefined ||
        (isForEach && mapper === undefined)
      ) {
        manual(asNode(node));
        return;
      }
      const plan = planOptions(code, options);
      if (plan.kind === 'manual') {
        manual(asNode(node));
        return;
      }
      const build = (spread: boolean): string => {
        const sourceText = isForEach
          ? `${receiverText(code, source, spread)}.map(${code.getText(asNode(mapper ?? source))})`
          : code.getText(asNode(source));
        const inner = `all(${sourceText}, ${plan.text})`;
        return plan.discard ? `map(${inner}, () => undefined)` : inner;
      };
      const spreadByShape = isForEach && isSyntacticNonArray(source);
      const text = build(spreadByShape);
      if (hasPendingAutoDescendant(asNode(node), bindings)) {
        context.report({ node: asNode(node), messageId: 'autoAll' });
        return;
      }
      const suggest =
        isForEach && !spreadByShape && isTypedNonArray(source)
          ? [{ messageId: 'spreadIterable', fix: replaceCall(node, build(true)) }]
          : [];
      context.report({
        node: asNode(node),
        messageId: 'autoAll',
        fix: replaceCall(node, text),
        ...(suggest.length === 0 ? {} : { suggest }),
      });
    };

    const migrateRace = (node: NodeRecord, member: string): void => {
      const code = context.sourceCode;
      const args = node['arguments'] as readonly NodeRecord[];
      const wanted = member === 'race' ? 2 : 1;
      if (args.length !== wanted || args.some((arg) => arg['type'] === 'SpreadElement')) {
        manual(asNode(node));
        return;
      }
      if (hasPendingAutoDescendant(asNode(node), bindings)) {
        context.report({ node: asNode(node), messageId: 'autoRace' });
        return;
      }
      const list = args.map((arg) => code.getText(asNode(arg)));
      const text = member === 'race' ? `race([${list.join(', ')}])` : `race(${list.join('')})`;
      context.report({
        node: asNode(node),
        messageId: 'autoRace',
        fix: replaceCall(node, text),
      });
    };

    const migrateTimeout = (node: NodeRecord): void => {
      const code = context.sourceCode;
      const args = node['arguments'] as readonly NodeRecord[];
      const [operand, duration] = args;
      const ms =
        duration === undefined ? undefined : durationToMs(asNode(duration), bindings, code);
      if (args.length !== 2 || operand === undefined || ms === undefined) {
        manual(asNode(node));
        return;
      }
      context.report({
        node: asNode(node),
        messageId: 'suggestTimeout',
        suggest: [
          {
            messageId: 'timeout',
            fix: replaceCall(node, `timeout(${code.getText(asNode(operand))}, ${ms})`),
          },
        ],
      });
    };

    const migrateTimeoutOrElse = (node: NodeRecord): void => {
      const code = context.sourceCode;
      const args = node['arguments'] as readonly NodeRecord[];
      const [operand, options] = args;
      const durationProperty =
        options === undefined ? undefined : propertyNamed(options, 'duration');
      const orElseProperty = options === undefined ? undefined : propertyNamed(options, 'orElse');
      const durationValue = durationProperty?.['value'];
      const orElseValue = orElseProperty?.['value'];
      const ms = isRecord(durationValue)
        ? durationToMs(asNode(durationValue), bindings, code)
        : undefined;
      if (
        args.length !== 2 ||
        operand === undefined ||
        options === undefined ||
        (options['properties'] as readonly unknown[]).length !== 2 ||
        orElseProperty === undefined ||
        !isRecord(orElseValue) ||
        ms === undefined
      ) {
        manual(asNode(node));
        return;
      }
      const operandText = code.getText(asNode(operand));
      const fallback = succeedFallbackText(code, orElseValue, bindings);
      if (fallback === undefined) {
        const property = code.getText(asNode(orElseProperty));
        context.report({
          node: asNode(node),
          messageId: 'suggestTimeout',
          suggest: [
            {
              messageId: 'timeout',
              fix: replaceCall(node, `timeout(${operandText}, ${ms}, { ${property} })`),
            },
          ],
        });
        return;
      }
      context.report({
        node: asNode(node),
        messageId: 'autoTimeoutOrElse',
        fix: replaceCall(node, `timeout(${operandText}, ${ms}, { orElse: ${fallback} })`),
      });
    };

    const check = (node: Node): void => {
      const record = asRecord(node);
      const use = resolveCallee(record, bindings);
      if (use === undefined) return;
      if (
        use.module === 'Fiber' ||
        (use.module === 'Effect' && /^fork(Child)?$/.test(use.member))
      ) {
        context.report({ node, messageId: 'manualFork' });
        return;
      }
      if (use.module !== 'Effect') return;
      if (use.member === 'forEach' || use.member === 'all') migrateAll(record, use.member);
      else if (use.member === 'race' || use.member === 'raceAll') migrateRace(record, use.member);
      else if (use.member === 'timeout') migrateTimeout(record);
      else if (use.member === 'timeoutOrElse') migrateTimeoutOrElse(record);
    };

    return {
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

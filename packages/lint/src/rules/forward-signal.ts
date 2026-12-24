import type { Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { listOf, scopeAt } from '../kit/node-guards.ts';
import { getTypedServices } from '../kit/typed.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';
import { planInsertion } from './forward-signal/insertion.ts';
import type { Insertion } from './forward-signal/insertion.ts';
import { isAirlockCallee } from './forward-signal/airlock-callee.ts';
import { importBindings, matchListed } from './forward-signal/matching.ts';
import type { ImportBinding, SignalFunction, SignalTarget } from './forward-signal/matching.ts';
import { isShadowed, placeFunction, signalPlace } from './forward-signal/place.ts';
import type { ControllerSignal } from './forward-signal/controller-signal.ts';
import {
  controllerSignalAt,
  DEFAULT_RUN_SIGNAL,
  isLinked,
  linkEdit,
} from './forward-signal/controller-signal.ts';
import { typedTarget } from './forward-signal/typed-callee.ts';
import {
  createRawCallFinder,
  DEFAULT_RAW_CALL_OPTIONS,
  RAW_CALL_OPTIONS_SCHEMA,
} from './no-raw-library-call/raw-call-finder.ts';
import type { RawCallOptions } from './no-raw-library-call/raw-call-finder.ts';

export type { SignalFunction } from './forward-signal/matching.ts';

export const DEFAULT_FUNCTIONS: readonly SignalFunction[] = Object.freeze([
  Object.freeze({ name: 'fetch', argIndex: 1, option: 'signal' }),
  Object.freeze({
    name: 'setTimeout',
    module: 'node:timers/promises',
    argIndex: 2,
    option: 'signal',
  }),
  Object.freeze({ name: 'request', module: 'node:http', option: 'signal' }),
  Object.freeze({ name: 'request', module: 'node:https', option: 'signal' }),
  Object.freeze({ name: 'send', member: true, argIndex: 1, option: 'abortSignal' }),
]);

function calleeName(callee: NodeRecord): string | undefined {
  if (callee['type'] === 'Identifier') return String(callee['name']);
  const property = callee['property'];
  return callee['type'] === 'MemberExpression' &&
    isRecord(property) &&
    typeof property['name'] === 'string'
    ? property['name']
    : undefined;
}

type Signal = NonNullable<ReturnType<typeof signalPlace>>;
type FixInsertion = Extract<Insertion, { readonly kind: 'fix' }>;

function suggestion(signal: Signal, insertion: FixInsertion) {
  return {
    messageId: 'addSignal' as const,
    fix: (fixer: Parameters<typeof signal.edits>[0]) => [
      ...signal.edits(fixer),
      ...insertion.edit(fixer),
    ],
  };
}

function controllerFix(
  found: ControllerSignal,
  place: NodeRecord,
  signal: Signal | undefined,
  scope: Scope | null,
  run: string,
) {
  if (signal?.writable !== true || isShadowed(scope, place, signal.guardName, signal.adds))
    return {};
  return {
    fix: (fixer: Parameters<typeof signal.edits>[0]) => [
      linkEdit(found, run, fixer),
      ...signal.edits(fixer),
    ],
  };
}

const createForwardSignalRule = (): YagniRule =>
  defineYagniRule({
    name: 'forward-signal',
    meta: {
      type: 'problem',
      fixable: 'code',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: {
            functions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  module: { type: 'string' },
                  member: { type: 'boolean' },
                  option: { enum: ['signal', 'abortSignal'] },
                  argIndex: { type: 'integer', minimum: 0 },
                },
                required: ['name'],
                additionalProperties: false,
              },
            },
            noRawLibraryCall: RAW_CALL_OPTIONS_SCHEMA,
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Require cancellable calls inside an op or airlock callback to receive the run signal, and link a controller signal to it.',
      },
      messages: messagesOf('forward-signal'),
    },
    defaultOptions: [{ functions: DEFAULT_FUNCTIONS, noRawLibraryCall: DEFAULT_RAW_CALL_OPTIONS }],
    createOnce: (context) => {
      const rawCalls = createRawCallFinder(context);
      let functions: readonly SignalFunction[] = DEFAULT_FUNCTIONS;
      let names: CoreNames = new Map();
      let imports: ReadonlyMap<string, ImportBinding> = new Map();

      const targetOf = (call: NodeRecord, callee: NodeRecord): SignalTarget | undefined => {
        const listed = matchListed(callee, functions, imports);
        if (listed !== undefined) return listed;
        const services = getTypedServices(context);
        const name = calleeName(callee);
        return services === undefined || name === undefined
          ? undefined
          : typedTarget(services, asNode(call), name);
      };

      const check = (node: Node): void => {
        const call = asRecord(node);
        const callee = call['callee'];
        if (!isRecord(callee)) return;
        const place = placeFunction(call, context.sourceCode, names, (candidate) =>
          isAirlockCallee(context, names, candidate),
        );
        if (place === undefined) return;
        const target = targetOf(call, callee);
        if (target === undefined || rawCalls.reports(node)) return;
        const source = context.sourceCode.text;
        const signal = signalPlace(place, names, source);
        const insertion =
          signal === undefined ? undefined : planInsertion(call, target, signal.valueText, source);
        if (insertion?.kind === 'valid') return;
        context.report({
          node,
          messageId: 'missingSignal',
          data: { name: target.name },
          ...suggestFor(call, place, signal, insertion),
        });
      };

      const suggestFor = (
        call: NodeRecord,
        place: ReturnType<typeof placeFunction>,
        signal: Signal | undefined,
        insertion: Insertion | undefined,
      ) => {
        if (insertion?.kind !== 'fix' || signal?.writable !== true || place === undefined)
          return {};
        if (isShadowed(scopeAt(context.sourceCode, call), place, signal.guardName, signal.adds))
          return {};
        return { suggest: [suggestion(signal, insertion)] };
      };

      const checkController = (node: Node): void => {
        const member = asRecord(node);
        const scope = scopeAt(context.sourceCode, node);
        const found = controllerSignalAt(member, scope);
        if (found === undefined) return;
        const place = placeFunction(member, context.sourceCode, names, (candidate) =>
          isAirlockCallee(context, names, candidate),
        );
        if (place === undefined) return;
        const source = context.sourceCode.text;
        const signal = signalPlace(place, names, source);
        if (isLinked(found, signal?.adds === false ? signal.valueText : undefined, source)) return;
        const run = signal?.valueText ?? DEFAULT_RUN_SIGNAL;
        context.report({
          node,
          messageId: 'unlinkedControllerSignal',
          data: { controller: found.controller, run },
          ...controllerFix(found, place, signal, scope, run),
        });
      };

      return {
        before(): void {
          const [options] = readOptions<
            readonly [
              {
                readonly functions: readonly SignalFunction[];
                readonly noRawLibraryCall: Partial<RawCallOptions>;
              },
            ]
          >(context, [
            { functions: DEFAULT_FUNCTIONS, noRawLibraryCall: DEFAULT_RAW_CALL_OPTIONS },
          ]);
          functions = options.functions;
          rawCalls.configure(options.noRawLibraryCall);
        },
        Program(program: Node): void {
          rawCalls.read(program);
          names = coreNames(program);
          const body = asRecord(program)['body'];
          imports = importBindings(listOf(body));
        },
        CallExpression: check,
        MemberExpression: checkController,
      };
    },
  });

export const forwardSignalRule: YagniRule = Object.freeze(
  withEslintCreate('forward-signal', createForwardSignalRule()),
);

import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, parentOf, rangeOf } from '../kit/ast.ts';
import { emittedName } from '../kit/emitted-names.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { calledDeclarator, effectMemberOf } from '../kit/call-shapes.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import type { RuleHints } from '../kit/cross-file-hints.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { getTypedServices } from '../kit/typed.ts';
import { guideURL } from '../mapping.ts';
import { memoNamesOnce } from './migrate-cache/memo-names.ts';
import type { MemoNames } from './migrate-cache/memo-names.ts';
import { pipeUseOf } from './migrate-pipe.ts';
import { analyzeSite } from './migrate-gen/body.ts';
import type { Analysis, BodyEnv } from './migrate-gen/body.ts';
import { lookupSite } from './migrate-gen/site.ts';
import type { GenSite, SiteLookup } from './migrate-gen/site.ts';
import { opText } from './migrate-gen/spec.ts';
import { syncFunctions } from './migrate-gen/sync.ts';
import type { ResolvedRef } from './migrate-gen/spec.ts';
import { typeOnlyImportAfterGen } from './migrate-gen/type-import.ts';
import { opContextTidies } from './migrate-gen/op-context.ts';
import { coreNames } from '../kit/core-ops.ts';
import { paramsText } from '../kit/text.ts';
import { printRef, raisesOneErrorClass } from './migrate-gen/typed-inline.ts';
import { messagesOf } from '../catalogue.ts';
import { opNameAt, withOpName } from '../kit/op-naming.ts';
import { descendantsOf } from './migrate-services/edits.ts';
import { declaredVariablesAt, isProgramNode } from '../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [
  { readonly memoExports: RuleHints['memoExports']; readonly opImports?: readonly string[] },
];
const DEFAULT_OPTIONS: Options = Object.freeze([Object.freeze({ memoExports: Object.freeze([]) })]);

const CACHE_CONSTRUCTORS: ReadonlySet<string> = new Set(['make', 'makeWith']);

function cacheConstructions(program: NodeRecord, bindings: Bindings): readonly string[] {
  return descendantsOf(program).flatMap((node) => {
    const bound = calledDeclarator(node);
    if (bound?.callee['type'] !== 'MemberExpression') return [];
    const used = effectMemberOf(bound.callee, bindings);
    return used?.module === 'Cache' && CACHE_CONSTRUCTORS.has(used.member) ? [bound.name] : [];
  });
}

interface TypeRename {
  readonly name: string;
  readonly messageId: string;
}

const TYPE_NAMES: Readonly<Record<string, TypeRename>> = Object.freeze({
  Effect: Object.freeze({ name: 'Op', messageId: 'autoEffectType' }),
  Success: Object.freeze({ name: 'ValueOf', messageId: 'autoValueType' }),
  Error: Object.freeze({ name: 'ErrorOf', messageId: 'autoErrorType' }),
  Services: Object.freeze({ name: 'Deps', messageId: 'autoDepsType' }),
});

function needsParens(call: NodeRecord): boolean {
  const parent = parentOf(call);
  if (parent === undefined) return false;
  return (
    (parent['type'] === 'MemberExpression' && parent['object'] === call) ||
    (parent['type'] === 'CallExpression' && parent['callee'] === call)
  );
}

type Waiting = Extract<Analysis, { readonly kind: 'pending' | 'pendingSpec' }>;

interface WaitingReport {
  readonly messageId: string;
  readonly data?: Record<string, string>;
}

function waitingReport(waiting: Waiting): WaitingReport {
  if (waiting.kind === 'pending') return { messageId: 'pendingInner' };
  const callees = waiting.callees.map((name) => `\`${name}\``).join(', ');
  return { messageId: 'pendingCalleeSpec', data: { callees } };
}

export const migrateGenRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-gen',
    meta: {
      type: 'problem',
      fixable: 'code',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: {
            memoExports: { type: 'array', items: { type: 'string' } },
            opImports: { type: 'array', items: { type: 'string' } },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Replace Effect generators and Effect types with op and Op.',
        url: guideURL('generators'),
      },
      messages: messagesOf('migrate-gen'),
    },
    defaultOptions: DEFAULT_OPTIONS,
    createOnce: (context) => {
      let bindings: Bindings = new Map();
      let listed: readonly string[] = [];
      let opImports: ReadonlySet<string> | undefined;
      let memos: ReadonlySet<string> | undefined;
      let memoNames: MemoNames = () => new Set();
      let lookups = new WeakMap<object, SiteLookup>();
      let analyses = new WeakMap<object, Analysis>();
      let program: NodeRecord | undefined;
      let syncTexts: ReadonlyMap<NodeRecord, string> | undefined;

      const lookup = (call: NodeRecord): SiteLookup => {
        const cached = lookups.get(call);
        if (cached !== undefined) return cached;
        const found = lookupSite(call, bindings);
        lookups.set(call, found);
        return found;
      };
      const env: BodyEnv = {
        get sourceCode() {
          return context.sourceCode;
        },
        referencesOf: (declarator) =>
          declaredVariablesAt(context.sourceCode, declarator).flatMap((variable) =>
            variable.references.map((reference) => asRecord(reference.identifier)),
          ),
        get bindings() {
          return bindings;
        },
        get memos() {
          memos ??= new Set([
            ...listed,
            ...(program === undefined ? [] : cacheConstructions(program, bindings)),
          ]);
          return memos;
        },
        get memoNames() {
          return memoNames;
        },
        get opImports() {
          return opImports;
        },
        lookup,
        pipeUse: (call) => pipeUseOf(context, call, bindings),
        raisesOneErrorClass(operand) {
          const services = getTypedServices(context);
          return services !== undefined && raisesOneErrorClass(services, operand);
        },
        analyze(call) {
          const cached = analyses.get(call);
          if (cached !== undefined) return cached;
          const found = lookup(call);
          const result: Analysis =
            found.kind === 'site'
              ? analyzeSite(found.site, env)
              : { kind: 'manual', nodes: [call] };
          analyses.set(call, result);
          return result;
        },
      };

      const syncFunctionTexts = (): ReadonlyMap<NodeRecord, string> => {
        if (syncTexts !== undefined) return syncTexts;
        syncTexts = program === undefined ? new Map() : syncFunctions(program, env);
        return syncTexts;
      };

      const reportSite = (node: Node, call: NodeRecord, site: GenSite): void => {
        const syncText = syncFunctionTexts().get(call);
        if (syncText !== undefined) {
          const [syncStart, syncEnd] = rangeOf(call);
          context.report({
            node,
            messageId: 'autoSyncFunction',
            fix: (fixer: Fixer) => fixer.replaceTextRange([syncStart, syncEnd], syncText),
          });
          return;
        }
        const result = env.analyze(call);
        if (result.kind === 'manual') {
          for (const issue of result.nodes)
            context.report({ node: asNode(issue), messageId: 'fallbackYield' });
          return;
        }
        if (result.kind !== 'ok') {
          context.report({ node, ...waitingReport(result) });
          return;
        }
        const source = context.sourceCode.text;
        const wrap = (text: string): string => {
          const full = site.kind === 'fn' ? `${paramsText(source, site.fn)} => ${text}` : text;
          return site.kind === 'fn' && needsParens(call) ? `(${full})` : full;
        };
        const [start, end] = rangeOf(call);
        const opName = opNameAt(call, context.filename, source);
        const named = (text: string): string =>
          site.name === undefined ? withOpName(text, opName) : text;
        const fixText = wrap(
          named(
            opText(
              result.state,
              result.body,
              undefined,
              site.name,
              emittedName(context.sourceCode, 'op'),
            ),
          ),
        );
        const suggest: {
          messageId: string;
          fix: (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>;
        }[] = [];
        const typed = getTypedServices(context);
        if (typed !== undefined && result.state.refs.some((ref) => ref.operand !== undefined)) {
          const state = { complete: true };
          const resolve = (ref: Parameters<typeof printRef>[1]): ResolvedRef => {
            const printed = printRef(typed, ref);
            if (printed === undefined) {
              state.complete = false;
              return { error: undefined, deps: undefined };
            }
            return printed;
          };
          const inlineText = wrap(
            named(
              opText(
                result.state,
                result.body,
                resolve,
                site.name,
                emittedName(context.sourceCode, 'op'),
              ),
            ),
          );
          if (state.complete && inlineText !== fixText) {
            suggest.push({
              messageId: 'inlineSpec',
              fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], inlineText),
            });
          }
        }
        const importEdits = typeOnlyImportAfterGen(context.sourceCode, call, [
          ...result.state.services.values(),
        ]);
        context.report({
          node,
          messageId: 'autoGen',
          fix: (fixer: Fixer) => [
            ...importEdits.map((edit) =>
              fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text),
            ),
            fixer.replaceTextRange([start, end], fixText),
          ],
          ...(suggest.length > 0 ? { suggest } : {}),
        });
      };

      const checkCall = (node: Node): void => {
        const call = asRecord(node);
        const found = lookup(call);
        if (found.kind === 'none') return;
        if (found.kind === 'manual') {
          context.report({ node, messageId: found.messageId });
          return;
        }
        reportSite(node, call, found.site);
      };

      const checkType = (node: Node): void => {
        const record = asRecord(node);
        const parent = parentOf(record);
        if (parent?.['type'] !== 'TSTypeReference' || parent['typeName'] !== record) return;
        const used = resolveEffectMember(node, bindings);
        if (used?.module !== 'Effect') return;
        const replacement = TYPE_NAMES[used.member];
        if (replacement === undefined) return;
        const [start, end] = rangeOf(record);
        context.report({
          node,
          messageId: replacement.messageId,
          fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], replacement.name),
        });
      };

      const checkContexts = (programNode: Node): void => {
        const bodyEnv = { sourceCode: context.sourceCode, bindings, names: coreNames(programNode) };
        for (const tidy of opContextTidies(asRecord(programNode), bodyEnv)) {
          context.report({
            node: asNode(tidy.node),
            messageId: 'autoOpContext',
            fix: (fixer: Fixer) =>
              tidy.edits.map((edit) =>
                fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text),
              ),
          });
        }
      };

      return {
        before(): void {
          const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
          listed = options.memoExports;
          opImports = options.opImports === undefined ? undefined : new Set(options.opImports);
        },
        Program(programNode: Node): void {
          if (!isProgramNode(programNode)) return;
          memos = undefined;
          lookups = new WeakMap();
          analyses = new WeakMap();
          syncTexts = undefined;
          program = asRecord(programNode);
          bindings = collectBindingsWithGlobals(context.sourceCode, programNode);
          memoNames = memoNamesOnce(program, bindings);
          checkContexts(programNode);
        },
        CallExpression: checkCall,
        TSQualifiedName: checkType,
      };
    },
  }),
);

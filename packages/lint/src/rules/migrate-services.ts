import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf, nodesOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectEffectBindings, resolveEffectMember } from '../kit/effect-bindings.ts';
import { memoNamesOnce } from './migrate-cache/memo-names.ts';
import type { MemoNames } from './migrate-cache/memo-names.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import type { RuleHints } from '../kit/cross-file-hints.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideURL } from '../mapping.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { classRewrite } from './migrate-services/class-rewrite.ts';
import { layerTypeFixOf } from './migrate-services/layer-types.ts';
import {
  copiedParts,
  entryText,
  layerCallMember,
  LAYER_ENTRY_MEMBERS,
  LAYER_MERGE_MEMBERS,
  plainDepsOf,
} from './migrate-services/layers.ts';
import {
  isCurriedHead,
  isInsideLayerMerge,
  isManagedRuntimeLayer,
  mergeItems,
  pipeCopiedParts,
  pipeItems,
  pipeRole,
} from './migrate-services/layer-maps.ts';
import { importedRuntimeFix, managedRuntimeFix } from './migrate-services/managed-runtime.ts';
import type { RuntimeRewrite } from './migrate-services/managed-runtime.ts';
import type { PlainDeps } from './migrate-services/layers.ts';
import { genericTagReplacement, readServiceClass } from './migrate-services/service-class.ts';
import { layerValueIsDeps } from './migrate-services/provided-deps.ts';
import { staticFixes, staticHintsOf } from './migrate-services/statics.ts';
import type { StaticHints } from './migrate-services/statics.ts';
import { serviceDepsFix } from './migrate-services/types.ts';
import { messagesOf } from '../catalogue.ts';
import { bodyReplacement } from './migrate-services/returns.ts';
import { isProgramNode } from '../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [
  {
    readonly providedDepsExports: RuleHints['providedDepsExports'];
    readonly plainDepsImports: readonly string[];
    readonly staticLayerImports: readonly string[];
    readonly serviceImports: readonly string[];
    readonly clockRuntimeExports: readonly string[];
  },
];
const DEFAULT_OPTIONS: Options = Object.freeze([
  Object.freeze({
    providedDepsExports: Object.freeze([]),
    plainDepsImports: Object.freeze([]),
    staticLayerImports: Object.freeze([]),
    serviceImports: Object.freeze([]),
    clockRuntimeExports: Object.freeze([]),
  }),
]);

export const migrateServicesRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-services',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: {
            providedDepsExports: { type: 'array', items: { type: 'string' } },
            plainDepsImports: { type: 'array', items: { type: 'string' } },
            staticLayerImports: { type: 'array', items: { type: 'string' } },
            serviceImports: { type: 'array', items: { type: 'string' } },
            clockRuntimeExports: { type: 'array', items: { type: 'string' } },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Replace Effect services and layers with interfaces, factories and wire.',
        url: guideURL('services-wire'),
      },
      messages: messagesOf('migrate-services'),
    },
    defaultOptions: DEFAULT_OPTIONS,
    createOnce: (context) => {
      let bindings: Bindings = new Map();
      let hinted: ReadonlySet<string> = new Set();
      let plain: PlainDeps = new Map();
      let clockRuntimeExports: ReadonlySet<string> = new Set();
      let staticHints: StaticHints = staticHintsOf([], []);
      let memoNames: MemoNames = () => new Set();
      let reported = new Set<NodeRecord>();

      const replacing = (range: readonly [number, number], text: string) => (fixer: Fixer) =>
        fixer.replaceTextRange([range[0], range[1]], text);

      const fixed = (
        node: Node,
        messageId: string,
        range: readonly [number, number],
        text: string,
      ) => {
        context.report({ node, messageId, fix: replacing(range, text) });
      };

      const fixedLayer = (node: Node, messageId: string, call: NodeRecord, text: string): void => {
        const range = rangeOf(call);
        const body = bodyReplacement(context.sourceCode.text, call, range, text);
        fixed(node, messageId, body.range, body.text);
      };

      const pendingIn = (node: Node, parts: readonly NodeRecord[]): boolean => {
        if (!parts.some((part) => hasPendingInnerUse(asNode(part), bindings, true))) return false;
        context.report({ node, messageId: 'pendingInner' });
        return true;
      };

      const pending = (node: Node, call: NodeRecord): boolean =>
        pendingIn(node, copiedParts(call, bindings));

      const checkClass = (node: Node): void => {
        const record = asRecord(node);
        const service = readServiceClass(record, bindings);
        if (service === undefined) return;
        const id = record['id'];
        const target = isRecord(id) ? asNode(id) : node;
        const name = isRecord(id) ? String(id['name']) : '';
        const rewrite = classRewrite(context.sourceCode, record, service, name, bindings);
        if (rewrite === undefined)
          context.report({ node: target, messageId: 'fallbackServiceMember' });
        else fixed(target, rewrite.messageId, rangeOf(record), rewrite.text);
      };

      const checkMergeLayer = (node: Node, record: NodeRecord): void => {
        const items = mergeItems(context.sourceCode, record, bindings, plain);
        if (items === undefined) context.report({ node, messageId: 'fallbackLayer' });
        else if (!pending(node, record)) {
          fixedLayer(node, 'autoLayerMerge', record, `{ ${items.join(', ')} }`);
        }
      };

      const checkEntryLayer = (node: Node, record: NodeRecord, member: string): void => {
        const entry = entryText(
          context.sourceCode,
          record,
          bindings,
          member === 'succeed' && layerValueIsDeps(record, bindings, hinted),
        );
        if (entry === undefined) context.report({ node, messageId: 'fallbackLayer' });
        else if (!pending(node, record)) {
          fixedLayer(node, 'autoLayerEntry', record, `{ ${entry} }`);
        }
      };

      const checkLayerCall = (node: Node, record: NodeRecord, member: string): void => {
        if (isInsideLayerMerge(record, bindings) || isManagedRuntimeLayer(record, bindings)) return;
        const role = pipeRole(context.sourceCode, record, bindings, plain);
        if (role !== undefined) {
          if (role.items === undefined) context.report({ node, messageId: 'fallbackLayer' });
        } else if (LAYER_MERGE_MEMBERS.has(member)) checkMergeLayer(node, record);
        else if (LAYER_ENTRY_MEMBERS.has(member)) checkEntryLayer(node, record, member);
        else context.report({ node, messageId: 'fallbackLayer' });
      };

      const managedLayerPending = (node: Node, layer: NodeRecord | undefined): boolean => {
        if (layer === undefined) return false;
        if (layerCallMember(layer, bindings) !== undefined) return pending(node, layer);
        if (pipeItems(context.sourceCode, layer, bindings, plain) === undefined) return false;
        return pendingIn(node, pipeCopiedParts(layer, bindings));
      };

      const runtimeFile = () => ({
        sourceCode: context.sourceCode,
        filename: context.filename,
        memoNames,
        bindings,
      });

      const reportFindings = (findings: RuntimeRewrite['findings']): void => {
        for (const { node, messageId, data } of findings) {
          if (reported.has(node)) continue;
          reported.add(node);
          context.report({ node: asNode(node), messageId, data });
        }
      };

      const checkManagedRuntime = (node: Node, record: NodeRecord): void => {
        const { fix, findings, blocked } = managedRuntimeFix(
          runtimeFile(),
          record,
          plain,
          clockRuntimeExports,
        );
        reportFindings(findings);
        const layer = nodesOf(record['arguments'])[0];
        if (fix === undefined) {
          if (blocked || findings.length === 0) {
            context.report({ node, messageId: 'fallbackLayer' });
          }
        } else if (!managedLayerPending(node, layer)) {
          fixed(node, 'autoManagedRuntime', fix.range, fix.text);
        }
      };

      const checkGenericTag = (node: Node, record: NodeRecord): void => {
        const alias = genericTagReplacement(context.sourceCode, record, bindings);
        if (alias === undefined) context.report({ node, messageId: 'fallbackServiceMember' });
        else fixed(asNode(alias.id), 'autoServiceInterface', alias.range, alias.text);
      };

      const checkPlainLayerCall = (node: Node, record: NodeRecord): void => {
        const member = layerCallMember(record, bindings);
        if (member === undefined) return;
        const args = nodesOf(record['arguments']);
        if (args[0]?.['type'] === 'ThisExpression' || isCurriedHead(record, bindings)) return;
        checkLayerCall(node, record, member);
      };

      const checkMemberCall = (node: Node, record: NodeRecord, callee: NodeRecord): void => {
        const items = pipeItems(context.sourceCode, record, bindings, plain);
        if (items !== undefined) {
          const skip =
            isManagedRuntimeLayer(record, bindings) ||
            pendingIn(node, pipeCopiedParts(record, bindings));
          if (!skip) fixedLayer(node, 'autoLayerMerge', record, `{ ${items.join(', ')} }`);
          return;
        }
        const use = resolveEffectMember(asNode(callee), bindings);
        if (use?.module === 'ManagedRuntime' && use.member === 'make') {
          checkManagedRuntime(node, record);
        } else if (use?.module === 'Context' && use.member === 'GenericTag') {
          checkGenericTag(node, record);
        } else checkPlainLayerCall(node, record);
      };

      const checkCall = (node: Node): void => {
        const record = asRecord(node);
        const callee = record['callee'];
        if (!isRecord(callee)) return;
        if (callee['type'] === 'CallExpression') {
          const curried = layerCallMember(record, bindings);
          if (curried !== undefined) checkLayerCall(node, record, curried);
        } else if (callee['type'] === 'Identifier') {
          const handle = importedRuntimeFix(runtimeFile(), record);
          if (handle === undefined) return;
          reportFindings(handle.findings);
          if (handle.fix !== undefined) {
            fixed(asNode(handle.node), 'autoManagedRuntime', handle.fix.range, handle.fix.text);
          }
        } else if (callee['type'] === 'MemberExpression') checkMemberCall(node, record, callee);
      };

      const checkType = (node: Node): void => {
        const scope = { sourceCode: context.sourceCode, bindings, plain, hinted };
        const result = layerTypeFixOf(scope, node);
        if (result === undefined) return;
        const { messageId, edits } = result;
        if (edits.length === 0) context.report({ node, messageId });
        else {
          context.report({
            node,
            messageId,
            fix: (fixer: Fixer) =>
              edits.map((one) => fixer.replaceTextRange([one.range[0], one.range[1]], one.text)),
          });
        }
      };

      const checkTypeReference = (node: Node): void => {
        const fix = serviceDepsFix(context.sourceCode, asRecord(node), bindings);
        if (fix !== undefined) fixed(asNode(fix.node), 'autoServiceDeps', fix.range, fix.text);
      };

      return {
        before(): void {
          const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
          hinted = new Set(options.providedDepsExports);
          plain = plainDepsOf(options.plainDepsImports);
          clockRuntimeExports = new Set(options.clockRuntimeExports);
          staticHints = staticHintsOf(options.staticLayerImports, options.serviceImports);
        },
        Program(program: Node): void {
          if (!isProgramNode(program)) return;
          bindings = collectBindingsWithGlobals(context.sourceCode, program);
          memoNames = memoNamesOnce(asRecord(program), {
            sourceCode: context.sourceCode,
            bindings: collectEffectBindings(program),
          });
          reported = new Set();
          for (const fix of staticFixes(
            context.sourceCode,
            asRecord(program),
            bindings,
            staticHints,
          )) {
            fixed(asNode(fix.node), fix.messageId, fix.range, fix.text);
          }
        },
        ClassDeclaration: checkClass,
        CallExpression: checkCall,
        TSQualifiedName: checkType,
        TSTypeReference: checkTypeReference,
      };
    },
  }),
);

import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import type { RuleHints } from '../kit/cross-file-hints.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { factoryConstants, isStaticLayerMember } from './migrate-services/factory.ts';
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
import type { PlainDeps } from './migrate-services/layers.ts';
import {
  declarationText,
  genericTagReplacement,
  readServiceClass,
} from './migrate-services/service-class.ts';
import type { ServiceClass } from './migrate-services/service-class.ts';
import { layerTypeIsDeps, layerValueIsDeps } from './migrate-services/provided-deps.ts';
import { staticFixes, staticHintsOf } from './migrate-services/statics.ts';
import type { StaticHints } from './migrate-services/statics.ts';
import { layerTypeFix, serviceDepsFix, typeArgCount } from './migrate-services/types.ts';
import { unusedTypeParamsEdit } from './migrate-services/type-params.ts';
import { messagesOf } from '../catalogue.ts';
import { depKey } from '../kit/names.ts';
import {
  asFunction,
  bodyReplacement,
  FACTORY_MAP_TYPE,
  isParameterAnnotation,
  returnedExpression,
} from './migrate-services/returns.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [
  {
    readonly providedDepsExports: RuleHints['providedDepsExports'];
    /** `"<local name>:<Service>"` per imported plain deps factory this file merges (T-1270). */
    readonly plainDepsImports: readonly string[];
    /** `"<local>.<member>:<Class>"` per static layer of an imported service class that this file uses (T-1310). */
    readonly staticLayerImports: readonly string[];
    /** Local names of the imported service classes (T-1310). */
    readonly serviceImports: readonly string[];
    /** Exported factories that build a runtime over their layer parameter and are called beside a clock layer (T-1360). */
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

/** What the rule replaces a service class by: the message id and the replacement text. */
interface ClassRewrite {
  readonly messageId: 'autoServiceInterface' | 'autoServiceFactory';
  readonly text: string;
}

/** True when a service class cannot be rewritten: it implements an interface, or a reference misses its default value or has members. */
function isUnrewritableClass(
  record: NodeRecord,
  service: ServiceClass,
  members: readonly NodeRecord[],
): boolean {
  const implemented = record['implements'];
  if (Array.isArray(implemented) && implemented.length > 0) return true;
  return service.kind === 'reference' && (service.defaultValue === undefined || members.length > 0);
}

/** The rewrite of a service class into an interface (plus its default or factory constants), or undefined for a fallback. */
function classRewrite(
  sourceCode: SourceCode,
  record: NodeRecord,
  service: ServiceClass,
  name: string,
  bindings: Bindings,
): ClassRewrite | undefined {
  const members = (asRecord(record['body'] as Node)['body'] ?? []) as readonly NodeRecord[];
  const declaration =
    service.shape === undefined ? undefined : declarationText(sourceCode, record, service.shape);
  if (declaration === undefined || isUnrewritableClass(record, service, members)) return undefined;
  if (service.kind === 'reference' && service.defaultValue !== undefined) {
    const entry = `export const ${depKey(name)}Default = { ${depKey(name)}: ${sourceCode.getText(asNode(service.defaultValue))} };`;
    return { messageId: 'autoServiceInterface', text: `${declaration}\n${entry}` };
  }
  if (members.length === 0) return { messageId: 'autoServiceInterface', text: declaration };
  const factories = members.every((member) => isStaticLayerMember(member, bindings))
    ? factoryConstants(sourceCode, name, members, bindings)
    : undefined;
  return factories === undefined
    ? undefined
    : { messageId: 'autoServiceFactory', text: `${declaration}\n${factories}` };
}

/** Rewrites Effect services and layers (Context.Service, Layer.*, ManagedRuntime) into interfaces, factories and `wire`. */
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
        url: guideUrl('services-wire'),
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

      /** Fix of a layer call that stands for a factory map; a map that is the expression body of an arrow gets parentheses. */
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

      /** True when the layer of a `ManagedRuntime.make` call still holds an inner use that another rule must rewrite first. */
      const managedLayerPending = (node: Node, layer: NodeRecord | undefined): boolean => {
        if (layer === undefined) return false;
        if (layerCallMember(layer, bindings) !== undefined) return pending(node, layer);
        if (pipeItems(context.sourceCode, layer, bindings, plain) === undefined) return false;
        return pendingIn(node, pipeCopiedParts(layer, bindings));
      };

      const checkManagedRuntime = (node: Node, record: NodeRecord): void => {
        const fix = managedRuntimeFix(
          context.sourceCode,
          context.filename,
          record,
          bindings,
          plain,
          clockRuntimeExports,
        );
        const layer = (record['arguments'] as readonly NodeRecord[])[0];
        if (fix === undefined) context.report({ node, messageId: 'fallbackLayer' });
        else if (!managedLayerPending(node, layer)) {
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
        const args = record['arguments'] as readonly NodeRecord[];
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
          const handle = importedRuntimeFix(context.sourceCode, context.filename, record);
          if (handle !== undefined) {
            fixed(asNode(handle.node), 'autoManagedRuntime', handle.range, handle.text);
          }
        } else if (callee['type'] === 'MemberExpression') checkMemberCall(node, record, callee);
      };

      /** True when `call` is a merge or entry layer call that this rule rewrites into a factory map. */
      const isRewritableLayer = (call: unknown): boolean => {
        if (!isRecord(call)) return false;
        const member = layerCallMember(call, bindings);
        if (member === undefined) {
          return pipeItems(context.sourceCode, call, bindings, plain) !== undefined;
        }
        if (LAYER_MERGE_MEMBERS.has(member)) {
          return mergeItems(context.sourceCode, call, bindings, plain) !== undefined;
        }
        return (
          LAYER_ENTRY_MEMBERS.has(member) &&
          entryText(context.sourceCode, call, bindings) !== undefined
        );
      };

      /** Edit that drops `: Layer.Layer<X, E>` from the function whose result is a rewritable layer call, or undefined. */
      const droppedReturnType = (ref: NodeRecord): readonly [number, number] | undefined => {
        const annotation = parentOf(ref);
        const fn = annotation === undefined ? undefined : asFunction(parentOf(annotation));
        if (annotation?.['type'] !== 'TSTypeAnnotation' || fn === undefined) return undefined;
        if (fn['returnType'] !== annotation || typeArgCount(ref) < 2) return undefined;
        if (!isRewritableLayer(returnedExpression(fn))) return undefined;
        const [refStart, refEnd] = rangeOf(ref);
        const colon = /:\s*$/.exec(context.sourceCode.text.slice(0, refStart));
        return colon === null ? undefined : [colon.index, refEnd];
      };

      /** The type reference whose type name is `node`, or undefined. */
      const referenceOf = (node: Node): NodeRecord | undefined => {
        const parent = parentOf(asRecord(node));
        return parent?.['type'] === 'TSTypeReference' && parent['typeName'] === asRecord(node)
          ? parent
          : undefined;
      };

      /** True when `ref` is a `Layer.Layer` type reference. */
      const isLayerRef = (ref: NodeRecord): boolean => {
        const name = ref['typeName'];
        if (!isRecord(name) || name['type'] !== 'TSQualifiedName') return false;
        const use = resolveEffectMember(asNode(name), bindings);
        return use?.module === 'Layer' && use.member === 'Layer';
      };

      /** True when this rule removes the layer type `ref` from its signature: a dropped return type or a parameter type. */
      const disappears = (ref: NodeRecord): boolean => {
        if (!isLayerRef(ref)) return false;
        if (droppedReturnType(ref) !== undefined) return true;
        const fix = layerTypeFix(ref, layerTypeIsDeps(ref, bindings, hinted));
        return fix === undefined && isParameterAnnotation(ref);
      };

      /** Reports a signature edit of `ref` together with the drop of the type parameters it leaves unread (T-1391). */
      const fixedSignature = (
        node: Node,
        messageId: string,
        ref: NodeRecord,
        edit: { readonly range: readonly [number, number]; readonly text: string },
      ): void => {
        const typeParams = unusedTypeParamsEdit(context.sourceCode, ref, disappears);
        const edits = typeParams === undefined ? [edit] : [typeParams, edit];
        context.report({
          node,
          messageId,
          fix: (fixer: Fixer) =>
            edits.map((one) => fixer.replaceTextRange([one.range[0], one.range[1]], one.text)),
        });
      };

      /** Rewrites the `Layer.Layer` type reference `ref`: a dropped return type, a deps type, a factory map parameter. */
      const checkLayerRef = (node: Node, ref: NodeRecord): void => {
        const dropped = droppedReturnType(ref);
        if (dropped !== undefined) {
          fixedSignature(node, 'autoLayerReturnType', ref, { range: dropped, text: '' });
          return;
        }
        const fix = layerTypeFix(ref, layerTypeIsDeps(ref, bindings, hinted));
        if (fix !== undefined) fixed(node, 'autoLayerType', fix.range, fix.text);
        else if (isParameterAnnotation(ref)) {
          fixedSignature(node, 'autoLayerParamType', ref, {
            range: rangeOf(ref),
            text: FACTORY_MAP_TYPE,
          });
        } else context.report({ node, messageId: 'fallbackLayer' });
      };

      const checkType = (node: Node): void => {
        const use = resolveEffectMember(node, bindings);
        if (use?.module !== 'Layer' || use.member !== 'Layer') return;
        const ref = referenceOf(node);
        if (ref === undefined) context.report({ node, messageId: 'fallbackLayer' });
        else checkLayerRef(node, ref);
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
          bindings = collectBindingsWithGlobals(
            context.sourceCode,
            program as unknown as ESTree.Program,
          );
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

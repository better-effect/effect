import type { ESTree, Fixer, Node } from '@oxlint/plugins';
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
  isCurriedHead,
  isInsideLayerMerge,
  isManagedRuntimeLayer,
  layerCallMember,
  LAYER_ENTRY_MEMBERS,
  importedRuntimeFix,
  LAYER_MERGE_MEMBERS,
  managedRuntimeFix,
  mergeItems,
  pipeCopiedParts,
  pipeItems,
  pipeRole,
  plainDepsOf,
} from './migrate-services/layers.ts';
import type { PlainDeps } from './migrate-services/layers.ts';
import {
  declarationText,
  genericTagReplacement,
  readServiceClass,
} from './migrate-services/service-class.ts';
import { layerTypeIsDeps, layerValueIsDeps } from './migrate-services/provided-deps.ts';
import { staticFixes, staticHintsOf } from './migrate-services/statics.ts';
import type { StaticHints } from './migrate-services/statics.ts';
import { layerTypeFix, serviceDepsFix, typeArgCount } from './migrate-services/types.ts';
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
  },
];
const DEFAULT_OPTIONS: Options = [
  { providedDepsExports: [], plainDepsImports: [], staticLayerImports: [], serviceImports: [] },
];

/** Rewrites Effect services and layers (Context.Service, Layer.*, ManagedRuntime) into interfaces, factories and `wire`. */
export const migrateServicesRule: YagniRule = defineYagniRule({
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
      const members = (asRecord(record['body'] as Node)['body'] ?? []) as readonly NodeRecord[];
      const implemented = record['implements'];
      const declaration =
        service.shape === undefined
          ? undefined
          : declarationText(context.sourceCode, record, service.shape);
      if (
        declaration === undefined ||
        (Array.isArray(implemented) && implemented.length > 0) ||
        (service.kind === 'reference' && (service.defaultValue === undefined || members.length > 0))
      ) {
        context.report({ node: target, messageId: 'fallbackServiceMember' });
        return;
      }
      if (service.kind === 'reference' && service.defaultValue !== undefined) {
        const entry = `export const ${depKey(name)}Default = { ${depKey(name)}: ${context.sourceCode.getText(asNode(service.defaultValue))} };`;
        fixed(target, 'autoServiceInterface', rangeOf(record), `${declaration}\n${entry}`);
        return;
      }
      if (members.length === 0) {
        fixed(target, 'autoServiceInterface', rangeOf(record), declaration);
        return;
      }
      const factories = members.every((member) => isStaticLayerMember(member, bindings))
        ? factoryConstants(context.sourceCode, name, members, bindings)
        : undefined;
      if (factories === undefined) {
        context.report({ node: target, messageId: 'fallbackServiceMember' });
        return;
      }
      fixed(target, 'autoServiceFactory', rangeOf(record), `${declaration}\n${factories}`);
    };

    const checkLayerCall = (node: Node, record: NodeRecord, member: string): void => {
      if (isInsideLayerMerge(record, bindings) || isManagedRuntimeLayer(record, bindings)) return;
      const role = pipeRole(context.sourceCode, record, bindings, plain);
      if (role !== undefined) {
        if (role.items === undefined) context.report({ node, messageId: 'fallbackLayer' });
        return;
      }
      if (LAYER_MERGE_MEMBERS.has(member)) {
        const items = mergeItems(context.sourceCode, record, bindings, plain);
        if (items === undefined) context.report({ node, messageId: 'fallbackLayer' });
        else if (!pending(node, record)) {
          fixedLayer(node, 'autoLayerMerge', record, `{ ${items.join(', ')} }`);
        }
      } else if (LAYER_ENTRY_MEMBERS.has(member)) {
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
      } else {
        context.report({ node, messageId: 'fallbackLayer' });
      }
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (isRecord(callee) && callee['type'] === 'CallExpression') {
        const curried = layerCallMember(record, bindings);
        if (curried !== undefined) checkLayerCall(node, record, curried);
        return;
      }
      if (isRecord(callee) && callee['type'] === 'Identifier') {
        const handle = importedRuntimeFix(context.sourceCode, context.filename, record);
        if (handle !== undefined) {
          fixed(asNode(handle.node), 'autoManagedRuntime', handle.range, handle.text);
        }
        return;
      }
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
      const items = pipeItems(context.sourceCode, record, bindings, plain);
      if (items !== undefined) {
        if (
          isManagedRuntimeLayer(record, bindings) ||
          pendingIn(node, pipeCopiedParts(record, bindings))
        )
          return;
        fixedLayer(node, 'autoLayerMerge', record, `{ ${items.join(', ')} }`);
        return;
      }
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module === 'ManagedRuntime' && use.member === 'make') {
        const fix = managedRuntimeFix(
          context.sourceCode,
          context.filename,
          record,
          bindings,
          plain,
        );
        const layer = (record['arguments'] as readonly NodeRecord[])[0];
        if (fix === undefined) context.report({ node, messageId: 'fallbackLayer' });
        else if (layer !== undefined && layerCallMember(layer, bindings) !== undefined) {
          if (!pending(node, layer)) fixed(node, 'autoManagedRuntime', fix.range, fix.text);
        } else if (
          layer !== undefined &&
          pipeItems(context.sourceCode, layer, bindings, plain) !== undefined
        ) {
          if (!pendingIn(node, pipeCopiedParts(layer, bindings))) {
            fixed(node, 'autoManagedRuntime', fix.range, fix.text);
          }
        } else fixed(node, 'autoManagedRuntime', fix.range, fix.text);
        return;
      }
      if (use?.module === 'Context' && use.member === 'GenericTag') {
        const alias = genericTagReplacement(context.sourceCode, record, bindings);
        if (alias === undefined) context.report({ node, messageId: 'fallbackServiceMember' });
        else fixed(asNode(alias.id), 'autoServiceInterface', alias.range, alias.text);
        return;
      }
      const member = layerCallMember(record, bindings);
      if (member === undefined) return;
      const args = record['arguments'] as readonly NodeRecord[];
      if (args[0]?.['type'] === 'ThisExpression' || isCurriedHead(record, bindings)) return;
      checkLayerCall(node, record, member);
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

    const checkType = (node: Node): void => {
      const use = resolveEffectMember(node, bindings);
      if (use?.module !== 'Layer' || use.member !== 'Layer') return;
      const parent = parentOf(asRecord(node));
      const dropped =
        parent?.['type'] === 'TSTypeReference' && parent['typeName'] === asRecord(node)
          ? droppedReturnType(parent)
          : undefined;
      if (dropped !== undefined) {
        fixed(node, 'autoLayerReturnType', dropped, '');
        return;
      }
      const fix =
        parent?.['type'] === 'TSTypeReference' && parent['typeName'] === asRecord(node)
          ? layerTypeFix(parent, layerTypeIsDeps(parent, bindings, hinted))
          : undefined;
      const isRef = parent?.['type'] === 'TSTypeReference' && parent['typeName'] === asRecord(node);
      if (fix === undefined && isRef && isParameterAnnotation(parent)) {
        fixed(node, 'autoLayerParamType', rangeOf(parent), FACTORY_MAP_TYPE);
      } else if (fix === undefined) context.report({ node, messageId: 'fallbackLayer' });
      else fixed(node, 'autoLayerType', fix.range, fix.text);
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
});

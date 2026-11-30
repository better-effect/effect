import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { factoryText, isStaticLayerMember } from './migrate-services/factory.ts';
import {
  entryText,
  isInsideLayerMerge,
  layerCallMember,
  LAYER_ENTRY_MEMBERS,
  LAYER_MERGE_MEMBERS,
  managedRuntimeFix,
  mergeItems,
} from './migrate-services/layers.ts';
import { declarationText, readServiceClass } from './migrate-services/service-class.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Rewrites Effect services and layers (Context.Service, Layer.*, ManagedRuntime) into interfaces, factories and `wire`. */
export const migrateServicesRule: YagniRule = defineYagniRule({
  name: 'migrate-services',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect services and layers with interfaces, factories and wire.',
      url: guideUrl('services-wire'),
    },
    messages: {
      autoServiceInterface:
        'Replace this service class with an interface or type alias; see `#services-wire`.',
      suggestServiceFactory:
        'Replace this service class with an interface and a factory; see `#services-wire`.',
      toFactory: 'Rewrite into an interface plus an exported factory.',
      suggestLayerEntry: 'Replace this layer with a factory entry; see `#services-wire`.',
      toFactoryEntry: 'Rewrite into a factory map entry.',
      suggestLayerMerge:
        'Replace this layer merge with a spread of factory maps; see `#services-wire`.',
      toFactoryMap: 'Rewrite into a spread of factory maps.',
      suggestManagedRuntime:
        'Replace this runtime with `lazy(() => wire(...))`; see `#runtime-lazy`.',
      toLazyWire: 'Rewrite into `lazy` and `wire`.',
      manualLayerType:
        'Layer types and scoped layers have no automatic migration; see `#services-wire`.',
      manualServiceMember: 'This service member has no automatic migration; see `#services-wire`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();

    const replacing = (range: readonly [number, number], text: string) => (fixer: Fixer) =>
      fixer.replaceTextRange([range[0], range[1]], text);

    const checkClass = (node: Node): void => {
      const record = asRecord(node);
      const service = readServiceClass(record, bindings);
      if (service === undefined) return;
      const id = record['id'];
      const target = isRecord(id) ? asNode(id) : node;
      if (service.kind === 'reference') {
        context.report({ node: target, messageId: 'manualServiceMember' });
        return;
      }
      const members = (asRecord(record['body'] as Node)['body'] ?? []) as readonly NodeRecord[];
      const implemented = record['implements'];
      const declaration =
        service.shape === undefined
          ? undefined
          : declarationText(context.sourceCode, record, service.shape);
      if (members.length === 0) {
        if (declaration === undefined || (Array.isArray(implemented) && implemented.length > 0)) {
          context.report({ node: target, messageId: 'manualServiceMember' });
          return;
        }
        context.report({
          node: target,
          messageId: 'autoServiceInterface',
          fix: replacing(rangeOf(record), declaration),
        });
        return;
      }
      if (!members.every((member) => isStaticLayerMember(member, bindings))) {
        context.report({ node: target, messageId: 'manualServiceMember' });
        return;
      }
      const only = members.length === 1 ? members[0] : undefined;
      const name = isRecord(id) ? String(id['name']) : '';
      const factory =
        only === undefined || declaration === undefined || isRecord(record['typeParameters'])
          ? undefined
          : factoryText(context.sourceCode, name, only, bindings);
      context.report({
        node: target,
        messageId: 'suggestServiceFactory',
        ...(factory === undefined || declaration === undefined
          ? {}
          : {
              suggest: [
                {
                  messageId: 'toFactory',
                  fix: replacing(rangeOf(record), `${declaration}\n${factory}`),
                },
              ],
            }),
      });
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module === 'ManagedRuntime' && use.member === 'make') {
        const fix = managedRuntimeFix(context.sourceCode, record);
        context.report({
          node,
          messageId: 'suggestManagedRuntime',
          ...(fix === undefined
            ? {}
            : { suggest: [{ messageId: 'toLazyWire', fix: replacing(fix.range, fix.text) }] }),
        });
        return;
      }
      const member = layerCallMember(record, bindings);
      if (member === undefined) return;
      const args = record['arguments'] as readonly NodeRecord[];
      if (args[0]?.['type'] === 'ThisExpression') return;
      if (LAYER_MERGE_MEMBERS.has(member)) {
        if (isInsideLayerMerge(record, bindings)) return;
        const items = mergeItems(context.sourceCode, record, bindings);
        context.report({
          node,
          messageId: 'suggestLayerMerge',
          ...(items === undefined
            ? {}
            : {
                suggest: [
                  {
                    messageId: 'toFactoryMap',
                    fix: replacing(rangeOf(record), `{ ${items.join(', ')} }`),
                  },
                ],
              }),
        });
      } else if (LAYER_ENTRY_MEMBERS.has(member)) {
        if (isInsideLayerMerge(record, bindings)) return;
        const entry = entryText(context.sourceCode, record, bindings);
        context.report({
          node,
          messageId: 'suggestLayerEntry',
          ...(entry === undefined
            ? {}
            : {
                suggest: [
                  { messageId: 'toFactoryEntry', fix: replacing(rangeOf(record), `{ ${entry} }`) },
                ],
              }),
        });
      } else {
        context.report({ node, messageId: 'manualLayerType' });
      }
    };

    const checkType = (node: Node): void => {
      const use = resolveEffectMember(node, bindings);
      if (use?.module === 'Layer' && use.member === 'Layer') {
        context.report({ node, messageId: 'manualLayerType' });
      }
    };

    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      ClassDeclaration: checkClass,
      CallExpression: checkCall,
      TSQualifiedName: checkType,
    };
  },
});

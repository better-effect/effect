import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { entryText, layerCallMember, LAYER_ENTRY_MEMBERS, LAYER_MERGE_MEMBERS } from './layers.ts';
import type { PlainDeps } from './layers.ts';
import { mergeItems, pipeItems } from './layer-maps.ts';
import { layerTypeIsDeps } from './provided-deps.ts';
import {
  asFunction,
  FACTORY_MAP_TYPE,
  isParameterAnnotation,
  returnedExpression,
} from './returns.ts';
import { unusedTypeParamsEdit } from './type-params.ts';
import { layerTypeFix, typeArgCount } from './types.ts';
import type { Edit } from './edits.ts';

interface LayerTypeScope {
  readonly sourceCode: SourceCode;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly plain: PlainDeps;
  readonly hinted: ReadonlySet<string>;
}

interface LayerTypeFix {
  readonly messageId:
    | 'autoLayerReturnType'
    | 'autoLayerType'
    | 'autoLayerParamType'
    | 'fallbackLayer';
  readonly edits: readonly Edit[];
}

function isRewritableLayer(scope: LayerTypeScope, call: unknown): boolean {
  if (!isRecord(call)) return false;
  const member = layerCallMember(call, scope.bindings);
  if (member === undefined) {
    return pipeItems(scope.sourceCode, call, scope.bindings, scope.plain) !== undefined;
  }
  if (LAYER_MERGE_MEMBERS.has(member)) {
    return mergeItems(scope.sourceCode, call, scope.bindings, scope.plain) !== undefined;
  }
  return (
    LAYER_ENTRY_MEMBERS.has(member) &&
    entryText(scope.sourceCode, call, scope.bindings) !== undefined
  );
}

function droppedReturnType(
  scope: LayerTypeScope,
  ref: NodeRecord,
): readonly [number, number] | undefined {
  const annotation = parentOf(ref);
  const fn = annotation === undefined ? undefined : asFunction(parentOf(annotation));
  if (annotation?.['type'] !== 'TSTypeAnnotation' || fn === undefined) return undefined;
  if (fn['returnType'] !== annotation || typeArgCount(ref) < 2) return undefined;
  if (!isRewritableLayer(scope, returnedExpression(fn))) return undefined;
  const [refStart, refEnd] = rangeOf(ref);
  const colon = /:\s*$/.exec(scope.sourceCode.text.slice(0, refStart));
  return colon === null ? undefined : [colon.index, refEnd];
}

function referenceOf(node: Node): NodeRecord | undefined {
  const parent = parentOf(asRecord(node));
  return parent?.['type'] === 'TSTypeReference' && parent['typeName'] === asRecord(node)
    ? parent
    : undefined;
}

function isLayerRef(scope: LayerTypeScope, ref: NodeRecord): boolean {
  const name = ref['typeName'];
  if (!isRecord(name) || name['type'] !== 'TSQualifiedName') return false;
  const use = resolveEffectMember(asNode(name), scope.bindings);
  return use?.module === 'Layer' && use.member === 'Layer';
}

function disappears(scope: LayerTypeScope, ref: NodeRecord): boolean {
  if (!isLayerRef(scope, ref)) return false;
  if (droppedReturnType(scope, ref) !== undefined) return true;
  const fix = layerTypeFix(ref, layerTypeIsDeps(ref, scope.bindings, scope.hinted));
  return fix === undefined && isParameterAnnotation(ref);
}

function withTypeParams(scope: LayerTypeScope, ref: NodeRecord, edit: Edit): readonly Edit[] {
  const typeParams = unusedTypeParamsEdit(scope.sourceCode, ref, (one) => disappears(scope, one));
  return typeParams === undefined ? [edit] : [typeParams, edit];
}

function layerRefFix(scope: LayerTypeScope, ref: NodeRecord): LayerTypeFix {
  const dropped = droppedReturnType(scope, ref);
  if (dropped !== undefined) {
    const edits = withTypeParams(scope, ref, { range: dropped, text: '' });
    return { messageId: 'autoLayerReturnType', edits };
  }
  const fix = layerTypeFix(ref, layerTypeIsDeps(ref, scope.bindings, scope.hinted));
  if (fix !== undefined) return { messageId: 'autoLayerType', edits: [fix] };
  if (!isParameterAnnotation(ref)) return { messageId: 'fallbackLayer', edits: [] };
  const edits = withTypeParams(scope, ref, { range: rangeOf(ref), text: FACTORY_MAP_TYPE });
  return { messageId: 'autoLayerParamType', edits };
}

export function layerTypeFixOf(scope: LayerTypeScope, node: Node): LayerTypeFix | undefined {
  const use = resolveEffectMember(node, scope.bindings);
  if (use?.module !== 'Layer' || use.member !== 'Layer') return undefined;
  const ref = referenceOf(node);
  return ref === undefined ? { messageId: 'fallbackLayer', edits: [] } : layerRefFix(scope, ref);
}

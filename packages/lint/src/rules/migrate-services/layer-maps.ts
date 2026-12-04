import type { SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { isClockFixture } from '../migrate-time/clock-fixture.ts';
import {
  LAYER_ENTRY_MEMBERS,
  LAYER_MERGE_MEMBERS,
  NO_PLAIN_DEPS,
  copiedParts,
  entryText,
  layerCallMember,
  plainDepsEntry,
} from './layers.ts';
import type { Bindings, PlainDeps } from './layers.ts';

function mergeArgumentItems(
  sourceCode: SourceCode,
  arg: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps,
): readonly string[] | undefined {
  if (arg['type'] === 'SpreadElement') return undefined;
  const member = layerCallMember(arg, bindings);
  if (member === undefined) {
    if (isClockFixture(arg, sourceCode, bindings)) {
      return [`clock: () => ${sourceCode.getText(asNode(arg))}`];
    }
    return [plainDepsEntry(sourceCode, arg, plain) ?? `...${sourceCode.getText(asNode(arg))}`];
  }
  if (LAYER_MERGE_MEMBERS.has(member)) return mergeItems(sourceCode, arg, bindings, plain);
  if (!LAYER_ENTRY_MEMBERS.has(member)) return undefined;
  const entry = entryText(sourceCode, arg, bindings);
  return entry === undefined ? undefined : [entry];
}

export function mergeItems(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): readonly string[] | undefined {
  const items: string[] = [];
  for (const arg of call['arguments'] as readonly NodeRecord[]) {
    const argItems = mergeArgumentItems(sourceCode, arg, bindings, plain);
    if (argItems === undefined) return undefined;
    items.push(...argItems);
  }
  return items;
}

export function isInsideLayerMerge(call: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(call);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
  const member = layerCallMember(parent, bindings);
  return member !== undefined && LAYER_MERGE_MEMBERS.has(member);
}

function pipeOperands(call: NodeRecord, bindings: Bindings): readonly NodeRecord[] | undefined {
  const callee = call['callee'];
  if (
    !isRecord(callee) ||
    callee['type'] !== 'MemberExpression' ||
    callee['computed'] === true ||
    identifierName(callee['property']) !== 'pipe' ||
    !isRecord(callee['object'])
  ) {
    return undefined;
  }
  const args = call['arguments'] as readonly NodeRecord[];
  const operands = args.filter((arg) => {
    const member = layerCallMember(arg, bindings);
    const inner = arg['arguments'] as readonly NodeRecord[];
    return (
      member !== undefined &&
      LAYER_MERGE_MEMBERS.has(member) &&
      arg['type'] === 'CallExpression' &&
      isRecord(arg['callee']) &&
      arg['callee']['type'] === 'MemberExpression' &&
      inner.length === 1 &&
      inner[0]?.['type'] !== 'SpreadElement'
    );
  });
  return args.length > 0 && operands.length === args.length ? operands : undefined;
}

export function pipeItems(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): readonly string[] | undefined {
  const operands = pipeOperands(call, bindings);
  const callee = call['callee'];
  const receiver = isRecord(callee) ? callee['object'] : undefined;
  if (operands === undefined || !isRecord(receiver)) return undefined;
  const text = layerValueText(sourceCode, receiver, bindings, plain);
  if (text === undefined) return undefined;
  const items: string[] = [];
  const converted = text !== sourceCode.getText(asNode(receiver));
  const inner = text.slice(2, -2).trim();
  if (!converted) items.push(`...${text}`);
  else if (inner !== '') items.push(inner);
  for (const operand of operands) {
    const operandItems = mergeItems(sourceCode, operand, bindings, plain);
    if (operandItems === undefined) return undefined;
    items.push(...operandItems);
  }
  return items;
}

export function pipeCopiedParts(call: NodeRecord, bindings: Bindings): readonly NodeRecord[] {
  const callee = call['callee'];
  const receiver = isRecord(callee) ? callee['object'] : undefined;
  const out: NodeRecord[] = [];
  if (isRecord(receiver)) {
    out.push(
      ...(layerCallMember(receiver, bindings) === undefined
        ? [receiver]
        : copiedParts(receiver, bindings)),
    );
  }
  for (const operand of pipeOperands(call, bindings) ?? [])
    out.push(...copiedParts(operand, bindings));
  return out;
}

export function pipeRole(
  sourceCode: SourceCode,
  node: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): { readonly call: NodeRecord; readonly items: readonly string[] | undefined } | undefined {
  const holder = parentOf(node);
  const asReceiver = receiverCallOf(node, holder);
  const parent = asReceiver ?? holder;
  if (parent === undefined || parent['type'] !== 'CallExpression') return undefined;
  if (!isPipeCallee(parent['callee'])) return undefined;
  const direct =
    asReceiver === undefined
      ? (parent['arguments'] as readonly unknown[]).includes(node)
      : parent['callee'] === holder;
  return direct
    ? { call: parent, items: pipeItems(sourceCode, parent, bindings, plain) }
    : undefined;
}

function receiverCallOf(node: NodeRecord, holder: NodeRecord | undefined): NodeRecord | undefined {
  return holder?.['type'] === 'MemberExpression' && holder['object'] === node
    ? parentOf(holder)
    : undefined;
}

function isPipeCallee(callee: unknown): boolean {
  return (
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    identifierName(callee['property']) === 'pipe'
  );
}

export function isCurriedHead(call: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(call);
  return (
    parent !== undefined &&
    parent['type'] === 'CallExpression' &&
    parent['callee'] === call &&
    layerCallMember(parent, bindings) !== undefined
  );
}

export function isManagedRuntimeLayer(call: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(call);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
  const callee = parent['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return false;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'ManagedRuntime' && use.member === 'make';
}

export function layerValueText(
  sourceCode: SourceCode,
  layer: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): string | undefined {
  const member = layerCallMember(layer, bindings);
  if (member === undefined) {
    const piped = pipeItems(sourceCode, layer, bindings, plain);
    if (piped !== undefined) return `{ ${piped.join(', ')} }`;
    const entry = plainDepsEntry(sourceCode, layer, plain);
    return entry === undefined ? sourceCode.getText(asNode(layer)) : `{ ${entry} }`;
  }
  if (LAYER_MERGE_MEMBERS.has(member)) {
    const items = mergeItems(sourceCode, layer, bindings, plain);
    return items === undefined ? undefined : `{ ${items.join(', ')} }`;
  }
  if (LAYER_ENTRY_MEMBERS.has(member)) {
    const entry = entryText(sourceCode, layer, bindings);
    return entry === undefined ? undefined : `{ ${entry} }`;
  }
  return undefined;
}

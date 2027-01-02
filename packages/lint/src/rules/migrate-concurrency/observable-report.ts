import type { Context, Fixer } from '@oxlint/plugins';
import { asNode } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { getTypedServices } from '../../kit/typed.ts';
import { isDeferred, isOptionConstituent } from '../migrate-option/representation.ts';
import { planObservable } from './observable.ts';
import type { ValueType } from './observable-shared.ts';

const ABSENT_TYPES: ReadonlySet<string> = new Set(['undefined', 'void']);
const OPEN_TYPES: ReadonlySet<string> = new Set(['any', 'unknown']);

function valueTypeOf(
  context: Context,
  node: NodeRecord,
  isUpdater: boolean,
): ValueType | undefined {
  const services = getTypedServices(context);
  if (services === undefined) return undefined;
  const { checker } = services;
  const located = checker.getTypeAtLocation(services.toTsNode(asNode(node)));
  const returned = isUpdater ? located.getCallSignatures()[0]?.getReturnType() : undefined;
  const found = returned ?? located;
  const type = checker.getBaseConstraintOfType(found) ?? found;
  const parts = type.isUnion() ? type.types : [type];
  const isAbsent = parts.some((part) => ABSENT_TYPES.has(checker.typeToString(part)));
  return {
    isUnion: type.isUnion() || checker.getBaseTypeOfLiteralType(type).isUnion(),
    mayBeUndefined:
      isAbsent ||
      parts.some((part) => isDeferred(part) || OPEN_TYPES.has(checker.typeToString(part))),
    isAbsent,
    isOption: parts.some((part) => isOptionConstituent(checker, part)),
  };
}

export function reportObservable(
  context: Context,
  bindings: ReadonlyMap<string, EffectBinding>,
  record: NodeRecord,
): boolean {
  const env = {
    sourceCode: context.sourceCode,
    bindings,
    valueTypeOf: (node: NodeRecord, isUpdater = false) => valueTypeOf(context, node, isUpdater),
  };
  const plan = planObservable(env, record);
  if (plan === undefined) return false;
  const node = asNode(record);
  if (plan.kind === 'manual') {
    const { name, reason } = plan;
    context.report({ node, messageId: 'manualObservable', data: { name, reason } });
  } else if (plan.kind === 'pending') {
    context.report({ node, messageId: 'pendingInner' });
  } else {
    context.report({
      node,
      messageId: 'autoObservable',
      fix: (fixer: Fixer) =>
        plan.edits.map((edit) => fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text)),
    });
  }
  return true;
}

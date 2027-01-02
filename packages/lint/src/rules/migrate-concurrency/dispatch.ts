import type { Context, Fixer } from '@oxlint/plugins';
import { asNode } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { GatePlan } from './gate.ts';

const toFixRange = (range: readonly [number, number]): [number, number] => [range[0], range[1]];

function reportPlan(
  context: Context,
  record: NodeRecord,
  plan: GatePlan,
  manualId: 'manualGate' | 'manualSemaphore',
  pendingId: 'pendingGateImport' | 'pendingSemaphoreImport',
  autoId: 'autoGate' | 'autoSemaphore',
): void {
  if (plan.kind === 'manual') {
    context.report({
      node: asNode(record),
      messageId: manualId,
      data: { name: plan.name, reason: plan.reason },
    });
    return;
  }
  if (plan.kind === 'pending-import') {
    context.report({ node: asNode(record), messageId: pendingId });
    return;
  }
  if (plan.kind === 'pending') {
    context.report({ node: asNode(record), messageId: 'pendingInner' });
    return;
  }
  context.report({
    node: asNode(record),
    messageId: autoId,
    fix: (fixer: Fixer) =>
      plan.edits.map((edit) => fixer.replaceTextRange(toFixRange(edit.range), edit.text)),
  });
}

export function reportSemaphore(
  context: Context,
  record: NodeRecord,
  plan: GatePlan | undefined,
): boolean {
  if (plan === undefined) return false;
  reportPlan(context, record, plan, 'manualSemaphore', 'pendingSemaphoreImport', 'autoSemaphore');
  return true;
}

export function reportGate(
  context: Context,
  record: NodeRecord,
  plan: GatePlan | undefined,
): boolean {
  if (plan === undefined) return false;
  reportPlan(context, record, plan, 'manualGate', 'pendingGateImport', 'autoGate');
  return true;
}

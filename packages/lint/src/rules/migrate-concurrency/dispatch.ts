import type { Context, Fixer } from '@oxlint/plugins';
import { asNode } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { GatePlan } from './gate.ts';

interface ReportIds {
  readonly manual: 'manualGate' | 'manualSemaphore';
  readonly pending: 'pendingGateImport' | 'pendingSemaphoreImport';
  readonly auto: 'autoGate' | 'autoSemaphore';
}

export const GATE_IDS: ReportIds = Object.freeze({
  manual: 'manualGate',
  pending: 'pendingGateImport',
  auto: 'autoGate',
});

export const SEMAPHORE_IDS: ReportIds = Object.freeze({
  manual: 'manualSemaphore',
  pending: 'pendingSemaphoreImport',
  auto: 'autoSemaphore',
});

const toFixRange = (range: readonly [number, number]): [number, number] => [range[0], range[1]];

function send(context: Context, record: NodeRecord, plan: GatePlan, ids: ReportIds): void {
  if (plan.kind === 'manual') {
    context.report({
      node: asNode(record),
      messageId: ids.manual,
      data: { name: plan.name, reason: plan.reason },
    });
    return;
  }
  if (plan.kind === 'pending-import') {
    context.report({ node: asNode(record), messageId: ids.pending });
    return;
  }
  if (plan.kind === 'pending') {
    context.report({ node: asNode(record), messageId: 'pendingInner' });
    return;
  }
  context.report({
    node: asNode(record),
    messageId: ids.auto,
    fix: (fixer: Fixer) =>
      plan.edits.map((edit) => fixer.replaceTextRange(toFixRange(edit.range), edit.text)),
  });
}

export function reportPlan(
  context: Context,
  record: NodeRecord,
  plan: GatePlan | undefined,
  ids: ReportIds,
): boolean {
  if (plan === undefined) return false;
  send(context, record, plan, ids);
  return true;
}

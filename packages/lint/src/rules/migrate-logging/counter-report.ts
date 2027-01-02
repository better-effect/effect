import type { Context, Fixer, Node } from '@oxlint/plugins';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { planCounter } from './counter.ts';

export function reportCounter(
  context: Context,
  bindings: ReadonlyMap<string, EffectBinding>,
  node: Node,
  record: NodeRecord,
): boolean {
  const env = { sourceCode: context.sourceCode, bindings, filename: context.filename };
  const plan = planCounter(env, record);
  if (plan === undefined) return false;
  if (plan.kind === 'pending') context.report({ node, messageId: 'pendingInner' });
  else if (plan.kind === 'stray') {
    context.report({ node, messageId: 'manualMetricUpdate', data: { name: plan.name } });
  } else if (plan.kind === 'manual') {
    const { name, reason, method } = plan;
    if (method === undefined) {
      context.report({ node, messageId: 'manualCounterKind', data: { name, reason } });
    } else {
      context.report({ node, messageId: 'manualCounter', data: { name, reason, method } });
    }
  } else {
    const { method, edits } = plan;
    const replace = (fixer: Fixer) =>
      edits.map((edit) => fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text));
    context.report({ node, messageId: 'autoCounter', data: { method }, fix: replace });
  }
  return true;
}

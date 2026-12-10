import type { Context, Fix, Fixer, Node } from '@oxlint/plugins';
import { asNode } from './ast.ts';
import type { NodeRecord } from './ast.ts';

export interface ExitRewrite {
  readonly node: Node;
  readonly messageId: string;
  readonly fix: (fixer: Fixer) => Fix | Fix[];
}

export function reportExitRewrite(
  context: Context,
  rewrite: ExitRewrite,
  leftover: readonly NodeRecord[],
): void {
  if (leftover.length === 0) {
    context.report(rewrite);
    return;
  }
  for (const [index, use] of leftover.entries()) {
    context.report({
      node: asNode(use),
      messageId: 'fallbackExitUsage',
      ...(index === 0 ? { fix: rewrite.fix } : {}),
    });
  }
}

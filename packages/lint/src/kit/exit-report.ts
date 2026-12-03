import type { Context, Fix, Fixer, Node } from '@oxlint/plugins';
import { asNode } from './ast.ts';
import type { NodeRecord } from './ast.ts';

/** The rewrite of a call whose exit value is read later: where it is reported, the message and the fix. */
export interface ExitRewrite {
  readonly node: Node;
  readonly messageId: string;
  readonly fix: (fixer: Fixer) => Fix | Fix[];
}

/**
 * Reports `rewrite` when no use of the exit value is left over. Otherwise each leftover use gets its own report,
 * and the first of them carries the fix.
 */
export function reportExitRewrite(
  context: Context,
  rewrite: ExitRewrite,
  leftover: readonly NodeRecord[],
): void {
  if (leftover.length === 0) {
    context.report(rewrite);
    return;
  }
  leftover.forEach((use, index) => {
    context.report({
      node: asNode(use),
      messageId: 'fallbackExitUsage',
      ...(index === 0 ? { fix: rewrite.fix } : {}),
    });
  });
}

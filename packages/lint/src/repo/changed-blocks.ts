import { fail } from 'node:assert/strict';
import type { HostBlock, RuleRow } from './rule-blocks.ts';

export function changedBlocks(extraRows: readonly RuleRow[]): readonly HostBlock[] {
  return fail(notImplemented(extraRows));
}

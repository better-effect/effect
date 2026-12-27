import { limitOf } from '@better-effect/zf-process-rules';
import type { WiringContext } from './loop-context.ts';

export function graceOf(c: WiringContext): { readonly mergedOpenGraceMs?: number } {
  const read = limitOf(c.knowledge.limitsText, 'merged-open-grace');
  return read.kind === 'valid' ? { mergedOpenGraceMs: read.value } : {};
}

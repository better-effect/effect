import { limitOf } from '@better-effect/zf-process-rules';

export const ORPHAN_WAIT_KEY = 'orphan-ref-wait';

export function orphanWaitOf(limitsText: string): number | undefined {
  const read = limitOf(limitsText, ORPHAN_WAIT_KEY);
  return read.kind === 'valid' ? read.value : undefined;
}

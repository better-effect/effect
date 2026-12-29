import { isRecord } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';

const FAILED_OUTCOMES: readonly string[] = Object.freeze(['failed', 'blocked']);

export function failedEnding(text: string | undefined): boolean {
  if (text === undefined) return false;
  const parsed = recordOfJSON(text);
  if (parsed === undefined) return false;
  const row = parsed['ending'];
  return isRecord(row) && FAILED_OUTCOMES.includes(String(row['outcome']));
}

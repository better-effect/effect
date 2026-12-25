import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';

const FAILED_OUTCOMES: readonly string[] = Object.freeze(['failed', 'blocked']);

export function failedEnding(text: string | undefined): boolean {
  if (text === undefined) return false;
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return false;
  const row = parsed.value['ending'];
  return isRecord(row) && FAILED_OUTCOMES.includes(String(row['outcome']));
}

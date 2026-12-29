import { notImplemented } from '@better-effect/kernel';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from './airlocks/io.ts';

export function recordOfJSON(text: string): UnknownRecord | undefined {
  const parsed = parseJson(text);
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : undefined;
}

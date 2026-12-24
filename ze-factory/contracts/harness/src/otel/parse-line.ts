import { settleSync } from '@better-effect/kernel';

export function parseLine(line: string): unknown {
  const parsed = settleSync((): unknown => JSON.parse(line));
  return parsed.kind === 'ok' ? parsed.value : undefined;
}

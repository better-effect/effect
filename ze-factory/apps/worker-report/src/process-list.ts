import { basename } from 'node:path';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';

export interface ListedProcess {
  readonly pid: number;
  readonly harness: string;
}

export function parseProcessList(
  text: string,
  entries: readonly HarnessTelemetry[],
): readonly ListedProcess[] {
  return text.split('\n').flatMap((line) => {
    const [pid = '', command = ''] = line.trim().split(/\s+/u);
    const name = basename(command);
    const entry = entries.find((each) => each.processNames.includes(name));
    return entry === undefined ? [] : [{ pid: Number(pid), harness: entry.harness }];
  });
}

export function parseCwdList(text: string): ReadonlyMap<number, string> {
  const found = new Map<number, string>();
  let pid = Number.NaN;
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    if (line.startsWith('n') && !Number.isNaN(pid)) found.set(pid, line.slice(1));
  }
  return found;
}

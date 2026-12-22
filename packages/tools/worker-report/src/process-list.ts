import { basename } from 'node:path';

export const HARNESS_COMMANDS: readonly string[] = Object.freeze([
  'claude',
  'codex',
  'opencode',
  'grok',
]);

export interface ListedProcess {
  readonly pid: number;
  readonly harness: string;
}

export function parseProcessList(text: string): readonly ListedProcess[] {
  return text.split('\n').flatMap((line) => {
    const [pid = '', command = ''] = line.trim().split(/\s+/u);
    const harness = basename(command);
    return HARNESS_COMMANDS.includes(harness) ? [{ pid: Number(pid), harness }] : [];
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

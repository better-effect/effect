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

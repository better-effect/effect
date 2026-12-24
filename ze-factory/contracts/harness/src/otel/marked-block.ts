import { linesOf } from './setup-files.ts';

export const EXTRAS_START = '# >>> agent-director extras off';
export const EXTRAS_END = '# <<< agent-director extras off';

export function withoutExtras(text: string): string {
  const kept: string[] = [];
  let inBlock = false;
  for (const line of linesOf(text)) {
    if (line === EXTRAS_START) inBlock = true;
    if (!inBlock) kept.push(line);
    if (line === EXTRAS_END) inBlock = false;
  }
  return kept.join('\n').trimEnd();
}

export function extrasBlock(lines: readonly string[]): string {
  return lines.length === 0 ? '' : [EXTRAS_START, ...lines, EXTRAS_END].join('\n');
}

export function joinedParts(parts: readonly string[]): string {
  const kept = parts.filter((part) => part !== '');
  return kept.length === 0 ? '' : `${kept.join('\n\n')}\n`;
}

export function holdsBlock(text: string, block: string): boolean {
  const lines = linesOf(text);
  return linesOf(block)
    .filter((line) => !line.startsWith('#'))
    .every((line) => lines.includes(line));
}

export function notIsolated(dropped: number): string | undefined {
  return dropped === 0
    ? undefined
    : `the isolation is not complete: ${String(dropped)} listed items have a name or a path that is not safe to write, so they still load`;
}

import type { ProcessFileRead, ReadHow } from './model.ts';

export const PROCESS_FILE = '(?:(?<!packages/)ai-sdlc/[\\w./-]+\\.md|AGENTS\\.md)';
export const READ_TOOLS: readonly string[] = Object.freeze(['Read', 'read', 'read_file']);

export function processFilesIn(text: string): readonly string[] {
  return [...new Set(text.match(new RegExp(PROCESS_FILE, 'gu')) ?? [])];
}

export function readsOf(time: number, tool: string, detail: string): readonly ProcessFileRead[] {
  const how: ReadHow = READ_TOOLS.includes(tool) ? 'read' : 'shell';
  return processFilesIn(detail).map((path) => ({ time, path, how }));
}

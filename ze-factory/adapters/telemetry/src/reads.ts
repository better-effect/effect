import { processPathsIn } from '@better-effect/tools-process-docs';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import type { ProcessFileRead, ReadHow } from './model.ts';

export const READ_TOOLS: readonly string[] = Object.freeze(['Read', 'read', 'read_file']);

export function processFilesIn(text: string, layout: ProcessLayout): readonly string[] {
  return [...new Set(processPathsIn(text, layout))];
}

export function readsOf(
  time: number,
  tool: string,
  detail: string,
  layout: ProcessLayout,
): readonly ProcessFileRead[] {
  const how: ReadHow = READ_TOOLS.includes(tool) ? 'read' : 'shell';
  return processFilesIn(detail, layout).map((path) => ({ time, path, how }));
}

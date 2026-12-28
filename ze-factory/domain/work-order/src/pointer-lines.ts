import type { OrderPointer, WorkOrder } from '@better-effect/zf-model';
import { POINTER_LIMIT } from './code-pointers.ts';

export const SEARCH_LINES: readonly string[] = Object.freeze([
  '- Open a path of this list directly. Do not search for it.',
  '- Read the lines that you need, not the whole file. For a file over 100 KB, find the line first and read a range around it.',
  '- When you must search, ask for the file names first (`files_with_matches`), in one folder, and then read the lines of one file. A search that prints every match of the repository fills your context.',
]);

function pointerLine(pointer: OrderPointer): string {
  const ranges = pointer.ranges.length === 0 ? '' : `: lines ${pointer.ranges.join(', ')}`;
  const spec = pointer.spec === undefined ? '' : `; spec \`${pointer.spec}\``;
  const note = pointer.note === undefined ? '' : ` (${pointer.note})`;
  return `- \`${pointer.path}\`${ranges}${note}${spec}`;
}

function groupLines(title: string, pointers: readonly OrderPointer[]): readonly string[] {
  return pointers.length === 0 ? [] : [title, '', ...pointers.map(pointerLine), ''];
}

export function pointerLines(order: WorkOrder): readonly string[] {
  const { pointers } = order;
  if (pointers === undefined) return [];
  const root = order.worktree?.path ?? order.mainClone;
  return [
    '',
    '## Where to look in the code',
    '',
    `Each path is relative to \`${root}\`.`,
    '',
    ...groupLines(
      `The first ${String(POINTER_LIMIT)} files of the diff at most, with the lines after the change. \`inputs/files-changed.txt\` names all of them.`,
      pointers.filter((pointer) => pointer.from === 'diff'),
    ),
    ...groupLines(
      'The files that the issue names, with the lines that it gives:',
      pointers.filter((pointer) => pointer.from === 'issue'),
    ),
    ...SEARCH_LINES,
  ];
}

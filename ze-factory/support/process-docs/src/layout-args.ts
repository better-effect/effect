import type { ProcessLayout } from './model.ts';

const FOLDER_FLAG = '--folder';
const ENTRY_FLAG = '--entry';
const LAYOUT_FLAGS: readonly string[] = Object.freeze([FOLDER_FLAG, ENTRY_FLAG]);

export const LAYOUT_USAGE = `${FOLDER_FLAG} <process folder> ${ENTRY_FLAG} <entry file>`;

export interface LayoutArgs {
  readonly layout: ProcessLayout;
  readonly rest: readonly string[];
}

export function layoutArgs(args: readonly string[]): LayoutArgs | undefined {
  const values = new Map<string, string>();
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (!LAYOUT_FLAGS.includes(arg)) {
      rest.push(arg);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value === '' || values.has(arg)) return undefined;
    values.set(arg, value);
    index += 1;
  }
  const folder = values.get(FOLDER_FLAG);
  const entry = values.get(ENTRY_FLAG);
  if (folder === undefined || entry === undefined) return undefined;
  return { layout: { folder, entry }, rest };
}

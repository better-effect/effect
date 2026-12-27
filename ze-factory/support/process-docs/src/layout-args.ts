import { takeFlags } from '@better-effect/tools-io/options';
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
  const taken = takeFlags(args, LAYOUT_FLAGS);
  if (taken === undefined) return undefined;
  const folder = taken.values.get(FOLDER_FLAG);
  const entry = taken.values.get(ENTRY_FLAG);
  if (folder === undefined || entry === undefined) return undefined;
  return { layout: { folder, entry }, rest: taken.rest };
}

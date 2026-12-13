import { notImplemented } from '@better-effect/kernel';

/** Reads the sha of the first `Base:` line of a plan, or `undefined` when there is none. */
export const readBase: (text: string) => string | undefined = notImplemented;

/** The changed paths that the plan lists, sorted. A path counts when it is in a code span or a heading. */
export const listedPaths: (text: string, changed: readonly string[]) => readonly string[] =
  notImplemented;

import { join, resolve } from 'node:path';

export function isSamePath(one: string, other: string): boolean {
  return resolve(one) === resolve(other);
}

export function worktreesRootOf(mainClone: string, worktreesFolder: string): string {
  return resolve(join(mainClone, worktreesFolder));
}

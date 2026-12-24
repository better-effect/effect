export type ShaBase = `sha:${string}`;
export type ScratchBase =
  | 'origin/main'
  | 'issue-branch'
  | 'issue-branch-merged-with-main'
  | ShaBase;
export const SHA_BASE_PREFIX = 'sha:';

export function shaBaseOf(sha: string): ShaBase {
  return `${SHA_BASE_PREFIX}${sha}`;
}

export function shaOfBase(base: ScratchBase): string | undefined {
  return base.startsWith(SHA_BASE_PREFIX) ? base.slice(SHA_BASE_PREFIX.length) : undefined;
}

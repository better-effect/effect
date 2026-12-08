import { notImplemented } from '@better-effect/kernel';

export const DEFAULT_BASE_REF = 'origin/main';

export const isRedScopePath: (file: string) => boolean = notImplemented;

export const main: (
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
) => Promise<number> = notImplemented;

import { notImplemented } from '@better-effect/kernel';
import type { RedScopeSettings } from './settings.ts';

export const isRedScopePath: (file: string, settings: RedScopeSettings) => boolean = notImplemented;

export const main: (
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  settings: RedScopeSettings,
) => Promise<number> = notImplemented;

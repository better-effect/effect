import { notImplemented } from '@better-effect/kernel';
import type { WorkspaceLayout } from './package-options.ts';

export interface LayoutArgs {
  readonly layout: WorkspaceLayout;
  readonly rest: readonly string[];
}

export const layoutArgs: (args: readonly string[]) => LayoutArgs | undefined = notImplemented;

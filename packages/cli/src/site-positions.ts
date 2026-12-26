import { notImplemented } from '@better-effect/kernel';
import type { SiteDraft } from './types.ts';

export const followSites: (
  sites: readonly SiteDraft[],
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
) => SiteDraft[] = notImplemented;

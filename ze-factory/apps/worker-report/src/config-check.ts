import { CONFIG_LIST_ARGS, configFindingsOf } from '@better-effect/zf-git';
import type { GitRun } from './model.ts';

export type ConfigVerdict =
  | { readonly kind: 'clear' }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'refused'; readonly scope: string; readonly key: string };

export async function configVerdictOf(directory: string, run: GitRun): Promise<ConfigVerdict> {
  const listing = await run(directory, CONFIG_LIST_ARGS);
  if (listing.failed) return { kind: 'unreadable' };
  const found = configFindingsOf(listing.stdout)[0];
  return found === undefined ? { kind: 'clear' } : { kind: 'refused', ...found };
}

export function refusalText(directory: string, scope: string, key: string): string {
  return `the git config of ${directory} holds ${scope} ${key}, a key that can run code`;
}

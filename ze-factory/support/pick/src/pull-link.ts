import { notImplemented } from '@better-effect/kernel';

export type PullLink =
  | { readonly kind: 'linked' | 'not-open'; readonly issue: number }
  | { readonly kind: 'other-form'; readonly issues: readonly number[] }
  | { readonly kind: 'no-issue' };

export const pullLinkOf: (body: string, isOpen: (issue: number) => boolean) => PullLink =
  notImplemented;

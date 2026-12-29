import { notImplemented } from '@better-effect/kernel';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import type { GhContext } from './gh-tools.ts';

export const labelledIssuesOf: (context: GhContext) => IssueTrackerPort['issuesWithLabel'] =
  () => () =>
    notImplemented();

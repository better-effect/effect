import { notImplemented } from '@better-effect/kernel';

export interface OpenIssue {
  readonly number: number;
  readonly body: string;
}

export interface Link {
  readonly issue: number;
  readonly blocker: number;
}

export interface Plan {
  readonly issuesWithLines: number;
  readonly links: readonly Link[];
  readonly existing: number;
}

export const dependsOn: (body: string) => readonly number[] = notImplemented;

export const planLinks: (
  issues: readonly OpenIssue[],
  existing: (issue: number) => ReadonlySet<number>,
) => Plan = notImplemented;

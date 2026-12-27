import { notImplemented } from '@better-effect/kernel';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';

export interface KindTarget {
  readonly label: string;
  readonly inPlan: boolean;
}

export const kindTargetOf: (
  issue: Pick<BoardIssue, 'title' | 'body' | 'labels'>,
) => KindTarget | undefined = notImplemented;

export const saysPersonBuilds: (body: string) => boolean = notImplemented;

export const holdsCheckCommand: (body: string) => boolean = notImplemented;

export const waitsForPerson: (comments: readonly TrackerComment[]) => boolean = notImplemented;

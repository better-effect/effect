import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';

export const touchedAt: (comment: Pick<TrackerComment, 'createdAt' | 'updatedAt'>) => string = () =>
  notImplemented();
export const withoutFooter: (body: string) => string = () => notImplemented();
export const isRunLine: (body: string) => boolean = () => notImplemented();

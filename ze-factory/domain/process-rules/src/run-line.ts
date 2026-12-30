import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';

export const touchedAt: (
  comment: Pick<TrackerComment, 'createdAt' | 'updatedAt'>,
) => string = () => {
  return notImplemented();
};
export const withoutFooter: (body: string) => string = () => {
  return notImplemented();
};
export const isRunLine: (body: string) => boolean = () => {
  return notImplemented();
};

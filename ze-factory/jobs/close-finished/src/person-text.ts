import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';

export type Hold = 'question' | 'text' | 'sentence' | 'touched';

export const holdOf: (
  comments: readonly TrackerComment[],
  verdict?: Pick<TrackerComment, 'url' | 'createdAt'>,
) => Hold | undefined = () => {
  return notImplemented();
};

export const saysKeepOpen: (text: string) => boolean = () => {
  return notImplemented();
};

export const speaksOfClose: (text: string, known: readonly Readonly<RegExp>[]) => boolean = () => {
  return notImplemented();
};

export const leavesCloseToSweep: (body: string) => boolean = () => {
  return notImplemented();
};

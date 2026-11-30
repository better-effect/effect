import { Effect } from 'effect';

declare const write: unknown;
declare const requireKey: (key: string) => unknown;
declare const log: (error: unknown) => void;

export async function readFailure() {
  const error = await Effect.runPromise(Effect.flip(write));
  log(error);
}

export function rejectsLiveKey() {
  return () => Effect.runSync(requireKey('live'));
}

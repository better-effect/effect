import { Effect } from 'effect';
import { run, unwrap } from '@better-effect/kit/core';

declare const write: unknown;
declare const requireKey: (key: string) => unknown;
declare const log: (error: unknown) => void;

export async function readFailure() {
  const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));
  log(error);
}

export function rejectsLiveKey() {
  return () => Effect.runSync(requireKey('live'));
}

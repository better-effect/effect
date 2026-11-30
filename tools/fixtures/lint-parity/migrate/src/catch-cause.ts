import { Cause, Effect } from 'effect';

declare const write: Effect.Effect<void, Error>;
declare const report: (error: unknown) => void;

export const rollback = Effect.catchCause(write, (cause) => {
  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);
  report(Cause.squash(cause));
  return Effect.succeed(0);
});

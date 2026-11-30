import { Cause, Effect, Exit } from 'effect';

declare const main: unknown;
declare const report: (error: unknown) => void;

export async function cli() {
  const r = await Effect.runPromiseExit(main);
  if (Exit.isFailure(r)) {
    const e = Cause.squash(r.cause);
    report(e);
  }
}

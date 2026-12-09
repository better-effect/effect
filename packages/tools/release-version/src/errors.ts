import { err, NamedError } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';

export class ReleaseVersionError extends NamedError('ReleaseVersionError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export type Step<A> = SyncResult<A, Error>;

export function messageOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

export function toError(thrown: unknown): Error {
  return thrown instanceof Error
    ? thrown
    : new ReleaseVersionError({ message: String(thrown), cause: thrown });
}

export function fail(message: string, cause?: unknown): Step<never> {
  return err(
    cause === undefined
      ? new ReleaseVersionError({ message })
      : new ReleaseVersionError({ message, cause }),
  );
}

export function thrownOf(outcome: Exclude<Step<unknown>, { readonly kind: 'ok' }>): unknown {
  return outcome.kind === 'failure' ? outcome.error : outcome.defect;
}

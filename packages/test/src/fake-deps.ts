import { NamedError, notImplemented } from '@better-effect/kernel';

/**
 * What `fakeDeps` accepts: any subset of the deps, and for each port only the members a test needs.
 *
 * @see https://better-effect.dev/api/test/FakeDepsInput
 */
export type FakeDepsInput<D> = {
  readonly [K in keyof D]?: D[K] extends (...args: never) => unknown
    ? D[K]
    : D[K] extends object
      ? Partial<D[K]>
      : D[K];
};

/**
 * The defect that a dep member throws when the test did not script it; `path` names the member.
 *
 * @see https://better-effect.dev/api/test/Unimplemented
 */
export class Unimplemented extends NamedError('Unimplemented')<{
  readonly path: string;
  readonly message: string;
}> {}

/**
 * Builds the deps of a test from its scripted members; a call of any other throws `Unimplemented`.
 *
 * @see https://better-effect.dev/api/test/fakeDeps
 */
export const fakeDeps: <D extends object>(scripted?: FakeDepsInput<NoInfer<D>>) => D =
  notImplemented;

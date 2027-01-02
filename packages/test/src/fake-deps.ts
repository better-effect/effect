import { NamedError, panic } from '@better-effect/kernel';

const PROBE_KEYS: ReadonlySet<string> = new Set(['then', 'toJSON', 'asymmetricMatch']);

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

function isPlainObject(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

function unscripted(path: string, key: string | symbol): unknown {
  if (typeof key === 'symbol' || PROBE_KEYS.has(key)) return undefined;
  if (Reflect.has(Object.prototype, key)) return Reflect.get(Object.prototype, key);
  return standIn(path === '' ? key : `${path}.${key}`);
}

function withStandIns(target: object, path: string): object {
  return new Proxy(target, {
    get: (own, key, receiver): unknown =>
      Object.hasOwn(own, key) ? Reflect.get(own, key, receiver) : unscripted(path, key),
  });
}

function standIn(path: string): object {
  const unimplemented = (): never =>
    panic(
      new Unimplemented({
        path,
        message: `${path} is not scripted. Fix: add ${path} to the object passed to fakeDeps`,
      }),
    );
  const pull = async (): Promise<never> => {
    await Promise.resolve();
    return unimplemented();
  };
  Object.defineProperties(unimplemented, {
    name: { value: `Unimplemented(${path})` },
    [Symbol.asyncIterator]: { value: () => ({ next: pull }) },
  });
  return new Proxy(unimplemented, {
    get: (own, key, receiver): unknown =>
      typeof key === 'symbol' ? Reflect.get(own, key, receiver) : unscripted(path, key),
  });
}

/**
 * Builds the deps of a test from its scripted members; a call of any other throws `Unimplemented`.
 *
 * @see https://better-effect.dev/api/test/fakeDeps
 */
export function fakeDeps<D extends object>(scripted?: FakeDepsInput<NoInfer<D>>): D;
export function fakeDeps(scripted?: object): object {
  const deps: Record<string, unknown> = { ...scripted };
  for (const [key, value] of Object.entries(deps)) {
    if (isPlainObject(value)) deps[key] = withStandIns(value, key);
  }
  return withStandIns(deps, '');
}

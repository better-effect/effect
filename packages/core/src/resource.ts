// resource: pairs an acquisition with its release; the value is handed out as an async disposable.
import type { Op, Resource, ResourceOptions } from './types.ts';

export const DEFAULT_RELEASE_DEADLINE_MS = 30000;

export function resource<T, E, R>(
  acquire: Op<T, E, R>,
  release: (value: T) => void | PromiseLike<void>,
  options?: ResourceOptions,
): Op<Resource<T>, E, R>;
export function resource(): never {
  throw new Error('not implemented');
}

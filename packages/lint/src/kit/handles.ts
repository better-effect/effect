import type { Context } from '@oxlint/plugins';
import type { NodeRecord } from './ast.ts';

/** Names of the functions whose call creates a resource (released with `await using`). */
export const RESOURCE_FACTORIES: readonly string[] = ['resource'];

/** Names of the methods that take a lease (released with `await using`). */
export const LEASE_METHODS: readonly string[] = ['lease'];

/** Names of the methods that take a permit (released with `using`). */
export const PERMIT_METHODS: readonly string[] = ['acquire'];

/** What an acquisition hands out. */
export type AcquisitionKind = 'resource' | 'lease' | 'permit';

/** Recogniser of handle acquisitions for one file. */
export interface HandleMatcher {
  /** Kind of the acquisition in `init` (one optional outer `await`), or undefined when it is not one. */
  acquisitionKind(init: unknown): AcquisitionKind | undefined;
  /** True when `init` acquires a resource, lease or permit. */
  isAcquisition(init: unknown): boolean;
}

/** Builds the matcher of the file whose program node is `program`. */
export function createHandleMatcher(context: Context, program: NodeRecord): HandleMatcher {
  void context;
  void program;
  throw new Error('not implemented');
}

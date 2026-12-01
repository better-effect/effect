// RED stub for T-1503 (DL-123): the factory is renamed from Tagged. T-1504 replaces this file with
// the real rename of tagged.ts (factory + Timeout) and removes the old names.
import type { TaggedConstructor, TaggedError } from './types.ts';

export { Timeout } from './tagged.ts';

export type NamedError<Tag extends string> = TaggedError<Tag>;
export type NamedErrorConstructor<Tag extends string> = TaggedConstructor<Tag>;

export function NamedError<Tag extends string>(tag: Tag): NamedErrorConstructor<Tag> {
  throw new Error(`not implemented: NamedError(${tag})`);
}

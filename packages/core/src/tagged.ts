// Tagged: factory of tagged failure base classes. Stub: the signature is final, the body is not written yet.
import type { TaggedConstructor } from './types.ts';

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export function Tagged<Tag extends string>(tag: Tag): TaggedConstructor<Tag> {
  return notImplemented(tag);
}

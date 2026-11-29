// Tagged: factory of tagged failure base classes, and Timeout. Stub: signatures are final, bodies are not written yet.
import type { TaggedConstructor, TaggedError } from './types.ts';

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export function Tagged<Tag extends string>(tag: Tag): TaggedConstructor<Tag> {
  return notImplemented(tag);
}

export class Timeout extends Error implements TaggedError<'Timeout'> {
  declare readonly _tag: 'Timeout';
  declare readonly name: 'Timeout';
  declare readonly ms: number;

  constructor(fields: { readonly ms: number }) {
    super();
    notImplemented(fields);
  }

  toJSON(): { readonly _tag: 'Timeout'; readonly [field: string]: unknown } {
    return notImplemented();
  }
}

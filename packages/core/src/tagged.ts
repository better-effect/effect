// Tagged: factory of tagged failure base classes, and Timeout.
import type { TaggedConstructor } from './types.ts';

type Fields = Readonly<Record<PropertyKey, unknown>>;
type MessageHook = (fields: Fields) => string;

// Internal: a subclass registers a default-message builder here. The base constructor looks it up
// through `new.target` before `super` captures the stack, so the stack header is right.
const messageHooks = new WeakMap<object, MessageHook>();

export function Tagged<Tag extends string>(tag: Tag): TaggedConstructor<Tag> {
  class TaggedBase extends Error {
    constructor(fields: Fields = {}) {
      const own = Reflect.get(fields, 'message');
      const hook = messageHooks.get(new.target);
      super(typeof own === 'string' ? own : hook !== undefined ? hook(fields) : tag);
      for (const key of Reflect.ownKeys(fields)) {
        if (!Object.prototype.propertyIsEnumerable.call(fields, key)) continue;
        Object.defineProperty(this, key, {
          value: Reflect.get(fields, key),
          enumerable: true,
          writable: false,
          configurable: false,
        });
      }
    }

    toJSON(): { readonly _tag: Tag; readonly [field: string]: unknown } {
      const wire: Record<string, unknown> = { _tag: tag };
      for (const key of Object.keys(this)) wire[key] = Reflect.get(this, key);
      return wire as { readonly _tag: Tag; readonly [field: string]: unknown };
    }
  }
  Object.defineProperty(TaggedBase.prototype, '_tag', { value: tag, enumerable: false });
  Object.defineProperty(TaggedBase.prototype, 'name', {
    value: tag,
    enumerable: false,
    writable: true,
    configurable: true,
  });
  // The class expression cannot express the conditional-rest constructor of TaggedConstructor.
  return TaggedBase as unknown as TaggedConstructor<Tag>;
}

const TimeoutBase: TaggedConstructor<'Timeout'> = Tagged('Timeout');

export class Timeout extends TimeoutBase<{ readonly ms: number }> {}

messageHooks.set(Timeout, (fields) => `timed out after ${String(Reflect.get(fields, 'ms'))} ms`);

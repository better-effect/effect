/* eslint-disable @typescript-eslint/no-empty-object-type -- `{}` is the intended "no fields" default of the constructor type; `{} extends Fields` detects it */
// NamedError: factory of named failure base classes (DL-123), and TimeoutLimitError (DL-114, DL-144).

export interface NamedError<Tag extends string> extends Error {
  readonly name: Tag;
  toJSON(): { readonly name: Tag; readonly [field: string]: unknown };
}
export interface NamedErrorConstructor<Tag extends string> {
  new <Fields extends object = {}>(
    ...args: 'name' extends keyof Fields
      ? [fieldsCannotDeclareName: never]
      : {} extends Fields
        ? [fields?: Fields]
        : [fields: Fields]
  ): NamedError<Tag> & Readonly<Fields>;
}

type Fields = Readonly<Record<PropertyKey, unknown>>;
type MessageHook = (fields: Fields) => string;

// Internal: a subclass registers a default-message builder here. The base constructor looks it up
// through `new.target` before `super` captures the stack, so the stack header is right.
const messageHooks = new WeakMap<object, MessageHook>();

export function NamedError<Tag extends string>(tag: Tag): NamedErrorConstructor<Tag> {
  class NamedBase extends Error {
    constructor(fields: Fields = {}) {
      const own = Reflect.get(fields, 'message');
      const hook = messageHooks.get(new.target);
      super(typeof own === 'string' ? own : hook !== undefined ? hook(fields) : tag);
      for (const key of Reflect.ownKeys(fields)) {
        if (!Object.prototype.propertyIsEnumerable.call(fields, key)) continue;
        if (key === 'name') continue;
        Object.defineProperty(this, key, {
          value: Reflect.get(fields, key),
          enumerable: true,
          writable: false,
          configurable: false,
        });
      }
    }

    toJSON(): { readonly name: Tag; readonly [field: string]: unknown } {
      const wire: Record<string, unknown> = { name: tag };
      for (const key of Object.keys(this)) wire[key] = Reflect.get(this, key);
      return wire as { readonly name: Tag; readonly [field: string]: unknown };
    }
  }
  // The discriminant is the platform `name`: read-only prototype data, no `_tag`.
  Object.defineProperty(NamedBase.prototype, 'name', {
    value: tag,
    enumerable: false,
    writable: false,
    configurable: true,
  });
  // The class expression cannot express the conditional-rest constructor of NamedErrorConstructor.
  return NamedBase as unknown as NamedErrorConstructor<Tag>;
}

const TimeoutBase: NamedErrorConstructor<'TimeoutLimitError'> = NamedError('TimeoutLimitError');

export class TimeoutLimitError extends TimeoutBase<{ readonly ms: number }> {}

messageHooks.set(
  TimeoutLimitError,
  (fields) => `timed out after ${String(Reflect.get(fields, 'ms'))} ms`,
);

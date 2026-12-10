/* eslint-disable @typescript-eslint/no-empty-object-type -- `{}` is the intended "no fields" default of the constructor type; `{} extends Fields` detects it */
import { panic } from './panic.ts';

export interface NamedError<Tag extends string> extends Error {
  readonly name: Tag;
  // eslint-disable-next-line @typescript-eslint/method-signature-style -- a property here makes a subclass toJSON() method fail with TS2425 (DL-384)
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

type FieldRecord = Readonly<Record<PropertyKey, unknown>>;
type MessageHook = (fields: FieldRecord) => string;

const MESSAGE_HOOK: unique symbol = Symbol.for('@better-effect/kernel/named-error-message');

function isNamedErrorConstructor<Tag extends string>(
  value: unknown,
): value is NamedErrorConstructor<Tag> {
  return typeof value === 'function';
}

function isMessageHook(value: unknown): value is MessageHook {
  return typeof value === 'function';
}

export function NamedError<Tag extends string>(tag: Tag): NamedErrorConstructor<Tag> {
  // oxlint-disable-next-line @better-effect/no-name-class-mismatch -- the class takes its name from the tag at runtime, so the binding name cannot match it
  class NamedBase extends Error {
    constructor(fields: FieldRecord = {}) {
      const own = Reflect.get(fields, 'message');
      const hook: unknown = Object.getOwnPropertyDescriptor(new.target, MESSAGE_HOOK)?.value;
      const fallback = isMessageHook(hook) ? hook(fields) : tag;
      super(typeof own === 'string' ? own : fallback);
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
      const wire: { name: Tag; [field: string]: unknown } = { name: tag };
      for (const key of Object.keys(this)) wire[key] = Reflect.get(this, key);
      return wire;
    }
  }
  Object.defineProperty(NamedBase.prototype, 'name', {
    value: tag,
    enumerable: false,
    writable: false,
    configurable: true,
  });
  const base: unknown = NamedBase;
  return isNamedErrorConstructor<Tag>(base)
    ? base
    : panic(new TypeError('NamedBase is not a class'));
}

const TimeoutBase: NamedErrorConstructor<'TimeoutLimitError'> = NamedError('TimeoutLimitError');

export class TimeoutLimitError extends TimeoutBase<{ readonly ms: number }> {}

Object.defineProperty(TimeoutLimitError, MESSAGE_HOOK, {
  value: (fields: FieldRecord): string => `timed out after ${String(Reflect.get(fields, 'ms'))} ms`,
  enumerable: false,
  writable: false,
  configurable: false,
});

export interface NamedError<Name extends string> extends Error {
  readonly name: Name;
  // eslint-disable-next-line @typescript-eslint/method-signature-style -- a property here makes a subclass toJSON() method fail with TS2425 (DL-384)
  toJSON(): { readonly name: Name; readonly [field: string]: unknown };
}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type NamedErrorConstructor<Name extends string> = new <Fields extends object = {}>(
  ...args: 'name' extends keyof Fields
    ? [fieldsCannotDeclareName: never]
    : // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
      {} extends Fields
      ? [fields?: Fields]
      : [fields: Fields]
) => NamedError<Name> & Readonly<Fields>;

interface MessagePreset {
  readonly owner: () => unknown;
  readonly build: (fields: object) => string;
}

function defaultMessage(
  name: string,
  preset: MessagePreset | undefined,
  target: unknown,
  fields: object,
): string {
  return preset !== undefined && target === preset.owner() ? preset.build(fields) : name;
}

function namedBase<Name extends string>(
  name: Name,
  preset: MessagePreset | undefined,
): NamedErrorConstructor<Name>;
function namedBase(
  name: string,
  preset: MessagePreset | undefined,
): new (fields?: object) => Error {
  // oxlint-disable-next-line @better-effect/no-name-class-mismatch -- the class takes its name from the argument at runtime, so the binding name cannot match it
  class NamedBase extends Error {
    constructor(fields: object = {}) {
      const own: unknown = Reflect.get(fields, 'message');
      super(typeof own === 'string' ? own : defaultMessage(name, preset, new.target, fields));
      for (const key of Reflect.ownKeys(fields)) {
        if (!Object.prototype.propertyIsEnumerable.call(fields, key)) continue;
        if (key === 'name') continue;
        const value: unknown = Reflect.get(fields, key);
        Object.defineProperty(this, key, {
          value,
          enumerable: true,
          writable: false,
          configurable: false,
        });
      }
    }

    toJSON(): { readonly name: string; readonly [field: string]: unknown } {
      const wire: { name: string; [field: string]: unknown } = { name };
      for (const key of Object.keys(this)) wire[key] = Reflect.get(this, key);
      return wire;
    }
  }
  Object.defineProperty(NamedBase.prototype, 'name', {
    value: name,
    enumerable: false,
    writable: false,
    configurable: true,
  });
  return NamedBase;
}

export function NamedError<Name extends string>(name: Name): NamedErrorConstructor<Name>;
export function NamedError(name: string): new (fields?: object) => Error {
  return namedBase(name, undefined);
}

const TimeoutBase: NamedErrorConstructor<'TimeoutLimitError'> = Object.freeze(
  namedBase('TimeoutLimitError', {
    owner: () => TimeoutLimitError,
    build: (fields) => `timed out after ${String(Reflect.get(fields, 'ms'))} ms`,
  }),
);

export class TimeoutLimitError extends TimeoutBase<{ readonly ms: number }> {}

import { describe, expect, it } from '@rstest/core';

import { NamedError, TimeoutLimitError } from '../../kernel/src/named-error.ts';

type Resource = { readonly resource: string };
type Loose = { x?: unknown };

function isResourceFields(value: unknown): value is Resource {
  return (
    typeof value === 'object' &&
    value !== null &&
    'resource' in value &&
    typeof value.resource === 'string'
  );
}

function findDescriptor(target: object, key: string): PropertyDescriptor | undefined {
  let current: object | null = target;
  while (current !== null) {
    const found = Object.getOwnPropertyDescriptor(current, key);
    if (found !== undefined) return found;
    current = Object.getPrototypeOf(current) as object | null;
  }
  return undefined;
}

function sameTagAndResource(
  x: Resource & { name: string },
  y: Resource & { name: string },
): boolean {
  return x.name === y.name && x.resource === y.resource;
}

function parseWire(text: string): unknown {
  return JSON.parse(text);
}

describe('core/named-error', () => {
  it('[B-Data-coreother02-01] a tagged failure is an Error with its tag and fields', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: '/users' });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(NotFound);
    expect(error.name).toBe('NotFound');
    expect(Reflect.has(error, '_tag')).toBe(false);
    expect(error.resource).toBe('/users');
  });

  it('[B-Data-coreother02-01] the message defaults to the tag', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    expect(new NotFound({ resource: '/users' }).message).toBe('NotFound');
  });

  it('[B-Data-coreother02-02] a message field becomes the Error message', () => {
    class Described extends NamedError('Described')<{
      message: string;
      code: number;
    }> {}
    const error = new Described({ message: 'gone', code: 404 });
    expect(error.message).toBe('gone');
    expect(error.code).toBe(404);
    expect(Error.prototype.toString.call(error).startsWith('Described: gone')).toBe(true);
  });

  it('[B-Data-coreother02-02] the stack is captured at construction', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const { stack } = new NotFound({ resource: '/a' });
    expect(typeof stack).toBe('string');
    expect(stack?.length).toBeGreaterThan(0);
    expect(stack?.split('\n')[0]?.startsWith('NotFound')).toBe(true);
    expect(stack).toContain('named-error.spec');
  });

  it('[B-Data-coreother02-02] a class without fields is constructed with no argument', () => {
    class Boom extends NamedError('Boom') {}
    const error = new Boom();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('Boom');
    expect(error.message).toBe('Boom');
    expect(Object.keys(error)).toStrictEqual([]);
  });

  it('[B-Data-coreother02-04] two tag factories make distinct base classes', () => {
    const first = NamedError('A');
    const second = NamedError('A');
    expect(first).not.toBe(second);
    class One extends first {}
    class Two extends second {}
    expect(new One()).not.toBeInstanceOf(Two);
    expect(new Two()).not.toBeInstanceOf(One);
  });

  it('[B-Data-coreother02-04] equal fields with different tags are told apart', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    class Denied extends NamedError('Denied')<Resource> {}
    const a = new NotFound({ resource: 'orders/42' });
    const b = new Denied({ resource: 'orders/42' });
    expect(a.name).not.toBe(b.name);
    expect(a instanceof NotFound).toBe(true);
    expect(a instanceof Denied).toBe(false);
    expect(b instanceof NotFound).toBe(false);
  });

  it('[B-Data-coreother02-04] there is no built-in structural equality', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const a = new NotFound({ resource: 'orders/42' });
    const b = new NotFound({ resource: 'orders/42' });
    expect(a).not.toBe(b);
    expect(sameTagAndResource(a, b)).toBe(true);
    for (const target of [a, b]) {
      expect(Reflect.has(target, 'equals')).toBe(false);
      expect(Reflect.has(target, 'hash')).toBe(false);
    }
  });

  it('[B-Data-coreother02-04] no policy metadata on a failure', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'orders/42' });
    for (const key of ['kind', 'exitCode', 'level', 'retryable']) {
      expect(Reflect.has(error, key)).toBe(false);
    }
  });

  it('[B-Data-coreother02-06] only own enumerable keys are copied, strings and symbols alike', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const marker = Symbol('marker');
    const fields = { resource: 'r', extra: 3, [marker]: 'm' };
    Object.defineProperty(fields, 'hidden', { value: 1, enumerable: false });
    const error = new NotFound(fields);
    expect(error.resource).toBe('r');
    expect(Reflect.get(error, 'extra')).toBe(3);
    expect(Reflect.get(error, marker)).toBe('m');
    expect(Object.hasOwn(error, 'hidden')).toBe(false);
    expect(Object.keys(error)).toStrictEqual(['resource', 'extra']);
    expect(Reflect.ownKeys(error)).toContain(marker);
  });

  it('[B-Data-coreother02-06] an own __proto__ key is data', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const parsed = parseWire('{"resource":"r","__proto__":{"polluted":true}}');
    if (!isResourceFields(parsed)) throw new Error('fixture is not a fields object');
    const error = new NotFound(parsed);
    expect(Object.getPrototypeOf(error)).toBe(NotFound.prototype);
    expect(Object.getOwnPropertyDescriptor(error, '__proto__')?.value).toStrictEqual({
      polluted: true,
    });
    expect(Reflect.get(error, 'polluted')).toBeUndefined();
    expect(Reflect.get(Object.prototype, 'polluted')).toBeUndefined();
  });

  it('[B-Data-coreother02-06] the same safety applies when the key is made with defineProperty', () => {
    class Loosely extends NamedError('Loosely')<Loose> {}
    const fields: Loose = {};
    Object.defineProperty(fields, '__proto__', {
      value: { x: 1 },
      enumerable: true,
      configurable: true,
      writable: true,
    });
    const error = new Loosely(fields);
    expect(Object.getPrototypeOf(error)).toBe(Loosely.prototype);
    expect(Object.getOwnPropertyDescriptor(error, '__proto__')?.value).toStrictEqual({
      x: 1,
    });
  });

  it('[B-Data-coreother02-06] inherited keys of the fields object are ignored', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const fields = { resource: 'r' };
    Object.setPrototypeOf(fields, { inherited: 1 });
    const error = new NotFound(fields);
    expect(Reflect.get(error, 'inherited')).toBeUndefined();
    expect(error.resource).toBe('r');
  });

  it('[B-Data-coreother02-06] the fields object is neither retained nor mutated', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const f = { resource: 'r' };
    const error = new NotFound(f);
    f.resource = 'changed';
    expect(error.resource).toBe('r');
    expect(Object.keys(f)).toStrictEqual(['resource']);
    expect(Object.isFrozen(f)).toBe(false);
  });

  it('[B-Data-coreother02-01] fields are read-only at run time', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    // Object.assign assigns with strict semantics: a refused write throws a TypeError.
    expect(() => Object.assign(error, { resource: 'z' })).toThrow(TypeError);
    expect(error.resource).toBe('r');
    expect(() => Object.assign(error, { name: 'other' })).toThrow(TypeError);
  });

  it('[B-Data-coreother02-01] name is non-enumerable prototype data', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    expect(Object.keys(error)).toStrictEqual(['resource']);
    expect(Object.hasOwn(error, 'name')).toBe(false);
    expect(Object.hasOwn(error, '_tag')).toBe(false);
    const descriptor = findDescriptor(NotFound.prototype, 'name');
    expect(descriptor?.enumerable).toBe(false);
    expect(descriptor !== undefined && 'value' in descriptor).toBe(true);
    expect(descriptor?.value).toBe('NotFound');
  });

  it('[B-Data-coreother02-05] wire form is tag plus fields', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const text = JSON.stringify(new NotFound({ resource: '/users' }));
    expect(parseWire(text)).toStrictEqual({ name: 'NotFound', resource: '/users' });
    expect(text).not.toContain('stack');
    expect(text).not.toContain('message');
  });

  it('[B-Data-coreother02-05] message appears on the wire only when it is a declared field', () => {
    class Described extends NamedError('Described')<{
      message: string;
      code: number;
    }> {}
    class Boom extends NamedError('Boom') {}
    const described = new Described({ message: 'gone', code: 404 });
    expect(parseWire(JSON.stringify(described))).toStrictEqual({
      name: 'Described',
      message: 'gone',
      code: 404,
    });
    const boom = new Boom();
    expect(boom.message).toBe('Boom');
    const boomWire = parseWire(JSON.stringify(boom));
    expect(typeof boomWire === 'object' && boomWire !== null && 'message' in boomWire).toBe(false);
  });

  it('[B-Data-coreother02-05] cause appears on the wire only when it is a declared field', () => {
    class Wrapped extends NamedError('Wrapped')<{ cause: string }> {}
    class Boom extends NamedError('Boom') {}
    expect(parseWire(JSON.stringify(new Wrapped({ cause: 'c' })))).toStrictEqual({
      name: 'Wrapped',
      cause: 'c',
    });
    expect(parseWire(JSON.stringify(new Boom()))).toStrictEqual({ name: 'Boom' });
  });

  it('[B-Data-coreother02-05] toJSON returns the same object that JSON.stringify prints', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'x' });
    expect(error.toJSON()).toStrictEqual({ name: 'NotFound', resource: 'x' });
    expect(Object.hasOwn(error, 'toJSON')).toBe(false);
    expect(typeof error.toJSON).toBe('function');
  });

  it('[B-Data-coreother02-05] a failure can be rebuilt from its wire form', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const original = new NotFound({ resource: '/users' });
    const wire = parseWire(JSON.stringify(original));
    if (!isResourceFields(wire)) throw new Error('wire form lost its fields');
    // The hand-written validator drops the name and passes the remaining fields on.
    const rebuilt = new NotFound({ resource: wire.resource });
    expect(rebuilt.name).toBe(original.name);
    expect(rebuilt.resource).toBe(original.resource);
  });

  it('[B-Data-coreother02-05] wire form from a failure with a symbol field', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const marker = Symbol('marker');
    const fields = { resource: 'r', [marker]: 'm' };
    const error = new NotFound(fields);
    expect(parseWire(JSON.stringify(error))).toStrictEqual({
      name: 'NotFound',
      resource: 'r',
    });
  });

  it('[B-Effect-coreconc01-52] TimeoutLimitError names its duration', () => {
    const timeout = new TimeoutLimitError({ ms: 1500 });
    expect(timeout).toBeInstanceOf(Error);
    expect(timeout.name).toBe('TimeoutLimitError');
    expect(timeout.ms).toBe(1500);
    expect(timeout.message).toContain('1500 ms');
  });

  it('[B-Effect-coreconc01-52] TimeoutLimitError wire form', () => {
    const timeout = new TimeoutLimitError({ ms: 1500 });
    expect(timeout.toJSON()).toStrictEqual({ name: 'TimeoutLimitError', ms: 1500 });
    expect(JSON.stringify(timeout)).toBe('{"name":"TimeoutLimitError","ms":1500}');
  });

  it('[B-Effect-coreconc01-52] TimeoutLimitError is recognised by tag and by class', () => {
    const timeout = new TimeoutLimitError({ ms: 10 });
    expect(timeout instanceof TimeoutLimitError).toBe(true);
    expect(timeout instanceof Error).toBe(true);
    expect(timeout.stack?.startsWith('TimeoutLimitError')).toBe(true);
    expect(() => Object.assign(timeout, { ms: 11 })).toThrow(TypeError);
  });

  for (const [ms, text] of [
    [0, '0 ms'],
    [1, '1 ms'],
    [250, '250 ms'],
  ] as const) {
    it(`[B-Effect-coreconc01-52] TimeoutLimitError message follows the configured duration (${String(ms)})`, () => {
      expect(new TimeoutLimitError({ ms }).message).toContain(text);
    });
  }

  it('[DL-58] a tagged failure has no _tag property', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    expect(Reflect.has(error, '_tag')).toBe(false);
    expect(Reflect.has(NotFound.prototype, '_tag')).toBe(false);
    expect(Reflect.has(new TimeoutLimitError({ ms: 1 }), '_tag')).toBe(false);
    expect(error.name).toBe('NotFound');
  });

  it('[DL-58] the name cannot be reassigned', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    expect(() => Object.assign(error, { name: 'other' })).toThrow(TypeError);
    expect(error.name).toBe('NotFound');
  });

  it('[DL-58] a fields object that declares name cannot construct', () => {
    class Bad extends NamedError('Bad')<{ readonly name: string }> {}
    class MaybeBad extends NamedError('MaybeBad')<{ readonly name?: string }> {}
    // @ts-expect-error the constructor argument has the type never
    const attempt = () => new Bad({ name: 'x' });
    // @ts-expect-error an optional name is rejected as well
    const maybe = () => new MaybeBad({});
    expect(typeof attempt).toBe('function');
    expect(typeof maybe).toBe('function');
  });

  it('[DL-58] a name key forced in through a cast does not replace the tag', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const forged: Resource = Object.assign({ resource: 'r' }, { name: 'forged' });
    const error = new NotFound(forged);
    expect(error.name).toBe('NotFound');
    expect(Object.keys(error)).toStrictEqual(['resource']);
    expect(parseWire(JSON.stringify(error))).toStrictEqual({
      name: 'NotFound',
      resource: 'r',
    });
  });

  it('[DL-58] a message given with the name stays the message', () => {
    class Described extends NamedError('Described')<{
      message: string;
      code: number;
    }> {}
    const error = new Described({ message: 'gone', code: 404 });
    expect(error.name).toBe('Described');
    expect(error.message).toBe('gone');
  });

  it('[DL-123] the factory is exported as NamedError and the old name is gone', async () => {
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).toContain('NamedError');
    expect(typeof NamedError).toBe('function');
    expect(exported).not.toContain('Tagged');
    expect(exported).not.toContain('TaggedError');
    expect(exported).not.toContain('TaggedConstructor');
  });

  it('[DL-123] the factory called with a name returns a constructor whose instances carry that name', () => {
    class Gone extends NamedError('Gone')<{ id: string }> {}
    const error = new Gone({ id: '7' });
    expect(error.name).toBe('Gone');
    expect(error.id).toBe('7');
    expect(error.toJSON()).toStrictEqual({ name: 'Gone', id: '7' });
  });

  it('[DL-123] the instance type is NamedError of the tag', () => {
    class Gone extends NamedError('Gone') {}
    const typed: NamedError<'Gone'> = new Gone();
    const literal: 'Gone' = typed.name;
    expect(literal).toBe('Gone');
  });

  it('[DL-123] the duration failure keeps its current name in this change', async () => {
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).toContain('TimeoutLimitError');
    expect(exported).not.toContain('TimeoutError');
    expect(new TimeoutLimitError({ ms: 1 }).name).toBe('TimeoutLimitError');
  });
});

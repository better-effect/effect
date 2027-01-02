import type { IdSource } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { throwNow } from '../../../kernel/test/support/ops.ts';
import { thrownBy } from './thrown-by.ts';

export interface IdSourceSubject {
  readonly prefix: string;
  readonly name: string;
  readonly make: () => IdSource;
}

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const LENGTH_MESSAGE = 'randomBytes: length must be a whole number of 0 or more, got ';

const BAD_LENGTHS: readonly (readonly [unknown, string])[] = [
  [-1, '-1'],
  [1.5, '1.5'],
  [Number.NaN, 'NaN'],
  [Number.POSITIVE_INFINITY, 'Infinity'],
  ['16', '"16"'],
  [true, 'true'],
  [1n, '1'],
  [null, 'null'],
  [undefined, 'undefined'],
  [Symbol('length'), 'symbol'],
];

export function trapped(target: object, traps: string[]): object {
  const handler = new Proxy<ProxyHandler<object>>(
    {},
    {
      get: (_handler, trap) => () => {
        traps.push(String(trap));
        return throwNow(new Error(`trap ${String(trap)} ran`));
      },
    },
  );
  return new Proxy(target, handler);
}

export async function expectRangeError(act: () => unknown, message: string): Promise<void> {
  const thrown = await thrownBy(act);
  expect(thrown).toBeInstanceOf(RangeError);
  expect(thrown).toHaveProperty('message', message);
}

export function idSourceContract({ prefix, name, make }: IdSourceSubject): void {
  const title = (caseNumber: number, behaviour: string): string =>
    `[${prefix}-${String(caseNumber).padStart(2, '0')}] ${name}: ${behaviour}`;

  describe(`id source contract: ${name}`, () => {
    it(title(1, 'the source is frozen and makes a new v4 UUID on each call'), () => {
      const source = make();
      const first = source.randomUUID();
      const second = source.randomUUID();
      expect(Object.isFrozen(source)).toBe(true);
      expect(first).toMatch(UUID_V4);
      expect(second).toMatch(UUID_V4);
      expect(second).not.toBe(first);
    });

    it(title(2, 'randomBytes returns exactly the asked number of bytes'), () => {
      const source = make();
      for (const length of [16, 0, 70_000]) {
        const bytes = source.randomBytes(length);
        expect(bytes).toBeInstanceOf(Uint8Array);
        expect(bytes).toHaveLength(length);
      }
    });

    it(title(3, 'a write to one result of randomBytes does not change the next'), () => {
      const source = make();
      const filled = new Uint8Array(16).fill(0xff);
      const first = source.randomBytes(16);
      first.fill(0xff);
      const second = source.randomBytes(16);
      expect(second).not.toBe(first);
      expect(second.buffer).not.toBe(first.buffer);
      expect(second).not.toStrictEqual(filled);
      expect(second.some((byte) => byte !== 0xff)).toBe(true);
      expect(first).toStrictEqual(filled);
    });

    it(title(4, 'a length that is not a whole number of 0 or more is a RangeError'), async () => {
      const source = make();
      for (const [length, shown] of BAD_LENGTHS) {
        await expectRangeError(
          () => Reflect.apply(source.randomBytes, undefined, [length]),
          `${LENGTH_MESSAGE}${shown}`,
        );
      }
    });

    it(title(5, 'a proxy as the length is named by its type and runs no trap'), async () => {
      const source = make();
      const traps: string[] = [];
      const lengths: readonly (readonly [object, string])[] = [
        [trapped({}, traps), 'object'],
        [trapped(() => undefined, traps), 'function'],
      ];
      for (const [length, shown] of lengths) {
        await expectRangeError(
          () => Reflect.apply(source.randomBytes, undefined, [length]),
          `${LENGTH_MESSAGE}${shown}`,
        );
      }
      expect(traps).toStrictEqual([]);
    });
  });
}

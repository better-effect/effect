export interface CountedValue {
  readonly value: object;
  readonly calls: () => number;
}

export function withOption(name: string, value: unknown, others: object = {}): object {
  const options = { ...others };
  Reflect.set(options, name, value);
  return options;
}

export function hostileObject(): CountedValue {
  let calls = 0;
  const convert = (): string => {
    calls += 1;
    return 'hostile';
  };
  return {
    value: { toString: convert, [Symbol.toPrimitive]: convert },
    calls: () => calls,
  };
}

export function changingOption(name: string, first: unknown, later: unknown): CountedValue {
  let calls = 0;
  const value = {};
  Reflect.defineProperty(value, name, {
    get: () => {
      calls += 1;
      return calls === 1 ? first : later;
    },
  });
  return { value, calls: () => calls };
}

Reflect.set(Reflect.getPrototypeOf([][Symbol.iterator]()) ?? {}, 'next', () => ({
  done: true,
  value: undefined,
}));

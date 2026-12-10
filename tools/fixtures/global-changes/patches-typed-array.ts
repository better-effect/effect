Reflect.set(
  Reflect.getPrototypeOf(Uint8Array.prototype) ?? {},
  'at',
  function patchedAt(): undefined {
    return undefined;
  },
);
